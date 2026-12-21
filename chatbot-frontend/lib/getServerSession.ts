import { cache } from "react";

import { COOKIE_NAMES } from "@data";
import { getApiErrorMessage } from "@lib/api-error";
import { getRefreshToken } from "@lib/getRefreshToken";
import { getToken } from "@lib/getToken";
import axios from "@config/axios";

export function buildAuthCookieHeader(token?: string, refreshToken?: string): string {
  return [
    token ? `${COOKIE_NAMES.ACCESS}=${token}` : "",
    refreshToken ? `${COOKIE_NAMES.REFRESH}=${refreshToken}` : "",
  ]
    .filter(Boolean)
    .join("; ");
}

const getServerSession = cache(async (): Promise<AuthSession | null> => {
  const [token, refreshToken] = await Promise.all([getToken(), getRefreshToken()]);
  const cookieHeader = buildAuthCookieHeader(token, refreshToken);

  if (!cookieHeader) {
    return null;
  }

  try {
    const { data } = await axios.get<AuthSession>("/api/auth/me", {
      headers: { cookie: cookieHeader },
    });
    return data;
  } catch (error: unknown) {
    console.error(getApiErrorMessage(error));
    return null;
  }
});

export default getServerSession;
