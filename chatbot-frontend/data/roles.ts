export const ROLES = {
  ADMIN: "admin",
  USER: "user",
} as const;

export const ADMIN_ROLES: readonly string[] = [ROLES.ADMIN];
