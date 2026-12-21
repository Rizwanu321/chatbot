export const USER_ROLE_META: Record<
  "admin" | "user",
  { label: string; tone: "default" | "secondary" }
> = {
  admin: { label: "Admin", tone: "default" },
  user: { label: "Member", tone: "secondary" },
};

export const USER_STATUS_META: Record<
  "active" | "inactive",
  { label: string; tone: "success" | "destructive" }
> = {
  active: { label: "Active", tone: "success" },
  inactive: { label: "Inactive", tone: "destructive" },
};
