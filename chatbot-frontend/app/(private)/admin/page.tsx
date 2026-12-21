import type { Metadata } from "next";

import { AccessDenied } from "@components/common/access-denied";
import { ADMIN_ROLES } from "@data";
import { getApiErrorMessage } from "@lib/api-error";
import { getRefreshToken } from "@lib/getRefreshToken";
import getServerSession, { buildAuthCookieHeader } from "@lib/getServerSession";
import { getToken } from "@lib/getToken";
import axios from "@config/axios";

import { AdminDashboard } from "./components";

export const metadata: Metadata = {
  title: "Admin Console",
};

const AdminPage = async () => {
  const session = await getServerSession();
  const isAdmin = ADMIN_ROLES.some((role: string) => session?.roles?.includes(role));
  if (!isAdmin) {
    return <AccessDenied />;
  }

  const initialData = await fetchAdminOverview();
  return (
    <AdminDashboard
      initialMetrics={initialData.metrics}
      initialGuardrails={initialData.guardrails}
      defaultTestEmail={session?.email ?? ""}
    />
  );
};

export default AdminPage;

// ─── Server-side data fetching ────────────────────────────────────────────────

const fetchAdminOverview = async (): Promise<{
  metrics: AdminMetricsResponse | null;
  guardrails: AdminGuardrailsResponse | null;
}> => {
  const [token, refreshToken] = await Promise.all([getToken(), getRefreshToken()]);
  const cookieHeader = buildAuthCookieHeader(token, refreshToken);
  const headers = cookieHeader ? { cookie: cookieHeader } : undefined;

  const [metricsRes, guardrailsRes] = await Promise.all([
    axios
      .get<AdminMetricsResponse>("/api/admin/metrics", { headers })
      .then((res) => res.data)
      .catch((error: unknown) => {
        console.error(getApiErrorMessage(error));
        return null;
      }),
    axios
      .get<AdminGuardrailsResponse>("/api/admin/guardrails", { headers })
      .then((res) => res.data)
      .catch((error: unknown) => {
        console.error(getApiErrorMessage(error));
        return null;
      }),
  ]);

  return { metrics: metricsRes, guardrails: guardrailsRes };
};
