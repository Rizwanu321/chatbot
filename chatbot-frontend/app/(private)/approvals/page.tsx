import type { Metadata } from "next";

import { ADMIN_ROLES, DEFAULT_PAGE_SIZE } from "@data";
import { getApiErrorMessage } from "@lib/api-error";
import { getRefreshToken } from "@lib/getRefreshToken";
import getServerSession, { buildAuthCookieHeader } from "@lib/getServerSession";
import { getToken } from "@lib/getToken";
import axios from "@config/axios";

import { ApprovalsTable } from "./components";

export const metadata: Metadata = {
  title: "Approvals",
};

const ApprovalsPage = async () => {
  const session = await getServerSession();
  const isAdmin = ADMIN_ROLES.some((role: string) => session?.roles?.includes(role));

  const [myInitialData, adminInitialData] = await Promise.all([
    fetchApprovals("/api/approvals/me"),
    isAdmin
      ? fetchApprovals("/api/approvals")
      : Promise.resolve<ApprovalsResponse>({ approvals: [], total: 0 }),
  ]);

  return (
    <ApprovalsTable
      isAdmin={isAdmin}
      myInitialData={myInitialData}
      adminInitialData={adminInitialData}
    />
  );
};

export default ApprovalsPage;

// ─── Server-side data fetching ────────────────────────────────────────────────

const fetchApprovals = async (
  endpoint: "/api/approvals/me" | "/api/approvals",
  page = 0,
  size = DEFAULT_PAGE_SIZE,
): Promise<ApprovalsResponse> => {
  const [token, refreshToken] = await Promise.all([getToken(), getRefreshToken()]);
  const cookieHeader = buildAuthCookieHeader(token, refreshToken);

  const params = new URLSearchParams({
    page: String(page),
    size: String(size),
  });

  try {
    const { data } = await axios.get<ApprovalsResponse>(
      `${endpoint}?${params.toString()}`,
      {
        headers: cookieHeader ? { cookie: cookieHeader } : undefined,
      },
    );
    return data;
  } catch (error: unknown) {
    console.error(getApiErrorMessage(error));
    return { approvals: [], total: 0 };
  }
};
