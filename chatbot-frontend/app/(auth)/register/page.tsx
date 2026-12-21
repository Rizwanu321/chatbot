import type { Metadata } from "next";

import { AuthShell } from "@components/common/auth-shell";
import { APP_TAGLINE, REGISTER_HIGHLIGHTS } from "@data";

import { RegisterForm } from "./components";

export const metadata: Metadata = {
  title: "Create Account",
};

const RegisterPage = () => {
  return (
    <AuthShell
      headline="Your own AI knowledge workspace in seconds."
      description="Create an account to upload private PDF, DOCX, TXT, or Markdown documents and chat with grounded, verifiable answers."
      mobileSubtitle="Create your isolated AI document workspace in seconds."
      footerText={`${APP_TAGLINE} • Powered by LangGraph & Pinecone`}
      highlights={REGISTER_HIGHLIGHTS}
    >
      <RegisterForm />
    </AuthShell>
  );
};

export default RegisterPage;
