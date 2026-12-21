import type { Metadata } from "next";

import { AccessDenied } from "@components/common/access-denied";
import { ADMIN_ROLES, DEFAULT_PAGE_SIZE } from "@data";
import { getApiErrorMessage } from "@lib/api-error";
import { getRefreshToken } from "@lib/getRefreshToken";
import getServerSession, { buildAuthCookieHeader } from "@lib/getServerSession";
import { getToken } from "@lib/getToken";
import axios from "@config/axios";

import { GuardrailsTable } from "./components";

export const metadata: Metadata = {
  title: "Guardrails Audit",
};

const GuardrailsPage = async () => {
  const session = await getServerSession();
  const isAdmin = ADMIN_ROLES.some((role: string) => session?.roles?.includes(role));
  if (!isAdmin) {
    return <AccessDenied />;
  }

  const initialData = await fetchGuardrailEvents();
  return <GuardrailsTable initialData={initialData} />;
};

export default GuardrailsPage;

// ─── Server-side data fetching ────────────────────────────────────────────────

const fetchGuardrailEvents = async (
  page = 0,
  size = DEFAULT_PAGE_SIZE,
): Promise<GuardrailAuditResponse> => {
  const [token, refreshToken] = await Promise.all([getToken(), getRefreshToken()]);
  const cookieHeader = buildAuthCookieHeader(token, refreshToken);

  const params = new URLSearchParams({
    page: String(page),
    size: String(size),
  });

  try {
    const { data } = await axios.get<GuardrailAuditResponse>(
      `/api/admin/guardrails/events?${params.toString()}`,
      {
        headers: cookieHeader ? { cookie: cookieHeader } : undefined,
      },
    );
    return data;
  } catch (error: unknown) {
    console.error(getApiErrorMessage(error));
    return {
      events: [],
      total: 0,
      summary: {
        total: 0,
        input_blocked: 0,
        output_blocked: 0,
        top_reason: null,
      },
    };
  }
};
