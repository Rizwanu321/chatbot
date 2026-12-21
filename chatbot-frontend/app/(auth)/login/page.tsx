import type { Metadata } from "next";

import { AuthShell } from "@components/common/auth-shell";
import { APP_TAGLINE, LOGIN_HIGHLIGHTS, PRIVATE_ROUTES } from "@data";

import { LoginForm } from "./components";

export const metadata: Metadata = {
  title: "Sign In",
};

type LoginPageProps = {
  searchParams: Promise<{ next?: string }>;
};

const LoginPage = async ({ searchParams }: LoginPageProps) => {
  const { next } = await searchParams;
  const redirectTo = getSafeRedirectPath(next);

  return (
    <AuthShell
      headline="Private, citation-grounded intelligence for your documents."
      description="Upload PDF, DOCX, TXT, and Markdown files into your isolated workspace for streaming Q&A, structured summaries, and governed multi-agent workflows."
      mobileSubtitle="Private, citation-grounded AI workspace for your documents."
      footerText={`${APP_TAGLINE} • Grounded Citations, Guardrails & HITL Governance`}
      highlights={LOGIN_HIGHLIGHTS}
    >
      <LoginForm redirectTo={redirectTo} />
    </AuthShell>
  );
};

export default LoginPage;

// ─── Helpers ──────────────────────────────────────────────────────────────────

const getSafeRedirectPath = (nextPath?: string): string => {
  if (!nextPath || !nextPath.startsWith("/") || nextPath.startsWith("//")) {
    return "/chat";
  }

  const isAllowed = PRIVATE_ROUTES.some(
    (route) =>
      nextPath === route ||
      nextPath.startsWith(`${route}/`) ||
      nextPath.startsWith(`${route}?`),
  );

  return isAllowed ? nextPath : "/chat";
};
