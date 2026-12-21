import type { Metadata } from "next";

import { AccessDenied } from "@components/common/access-denied";
import { ADMIN_ROLES, DEFAULT_PAGE_SIZE } from "@data";
import { getApiErrorMessage } from "@lib/api-error";
import { getRefreshToken } from "@lib/getRefreshToken";
import getServerSession, { buildAuthCookieHeader } from "@lib/getServerSession";
import { getToken } from "@lib/getToken";
import axios from "@config/axios";

import { UsersTable } from "./components";

export const metadata: Metadata = {
  title: "Users",
};

const UsersPage = async () => {
  const session = await getServerSession();
  const isAdmin = ADMIN_ROLES.some((role: string) => session?.roles?.includes(role));

  if (!isAdmin || !session) {
    return <AccessDenied />;
  }

  const initialData = await fetchUsers();
  return <UsersTable initialData={initialData} session={session} />;
};

export default UsersPage;

// ─── Server-side data fetching ────────────────────────────────────────────────

const fetchUsers = async (
  page = 0,
  size = DEFAULT_PAGE_SIZE,
): Promise<AdminUsersResponse> => {
  const [token, refreshToken] = await Promise.all([
    getToken(),
    getRefreshToken(),
  ]);
  const cookieHeader = buildAuthCookieHeader(token, refreshToken);

  const params = new URLSearchParams({
    page: String(page),
    size: String(size),
  });

  try {
    const { data } = await axios.get<AdminUsersResponse>(
      `/api/admin/users?${params.toString()}`,
      {
        headers: cookieHeader ? { cookie: cookieHeader } : undefined,
      },
    );
    return data;
  } catch (error: unknown) {
    console.error(getApiErrorMessage(error));
    return {
      users: [],
      total: 0,
      page,
      size,
      summary: {
        total: 0,
        active: 0,
        inactive: 0,
        admins: 0,
        members: 0,
      },
    };
  }
};
