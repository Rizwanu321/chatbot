type AdminUserItem = {
  id: string;
  email: string;
  full_name: string;
  tenant_id: string;
  roles: string[];
  groups: string[];
  is_active: boolean;
  created_at: string;
  updated_at: string;
  active_sessions: number;
  document_count: number;
  conversation_count: number;
  last_login_at: string | null;
};

type AdminUsersSummary = {
  total: number;
  active: number;
  inactive: number;
  admins: number;
  members: number;
};

type AdminUsersResponse = {
  users: AdminUserItem[];
  total: number;
  page?: number;
  size?: number;
  summary?: AdminUsersSummary;
};

type RevokeSessionsResponse = {
  revoked: boolean;
  user_id: string;
  revoked_sessions: number;
};
