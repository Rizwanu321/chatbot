export const COOKIE_NAMES = {
  ACCESS: "JWT_TOKEN",
  REFRESH: "REFRESH_TOKEN",
} as const;

export const PUBLIC_ROUTES = ["/login", "/register"] as const;

export const PRIVATE_ROUTES = [
  "/chat",
  "/documents",
  "/approvals",
  "/feedback",
  "/admin",
  "/users",
  "/guardrails",
  "/profile",
] as const;
