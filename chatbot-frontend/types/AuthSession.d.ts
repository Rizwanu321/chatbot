type AuthSession = {
  id: string;
  email: string;
  full_name: string;
  tenant_id: string;
  roles: string[];
  groups: string[];
  is_active: boolean;
  created_at: string;
  active_sessions: number | null;
};

type UserSession = AuthSession;

type AuthResponse = {
  access_token: string;
  token_type: string;
  expires_in: number;
  user: AuthSession;
};

type LogoutAllResponse = {
  logged_out_all: boolean;
  revoked_sessions: number;
};

type AuthHighlightIcon = "documents" | "agents" | "security";

type AuthHighlightItem = {
  icon: AuthHighlightIcon;
  title: string;
  shortLabel: string;
  description: string;
};
