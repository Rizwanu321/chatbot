export const APP_NAME = "Riz AI";
export const APP_TAGLINE = "Riz AI Enterprise RAG";

export const LOGIN_HIGHLIGHTS: readonly AuthHighlightItem[] = [
  {
    icon: "documents",
    title: "Grounded Document Intelligence",
    shortLabel: "Page Citations",
    description:
      "Page-level inline citations across your private PDF, DOCX, TXT, and Markdown library.",
  },
  {
    icon: "agents",
    title: "Multi-Agent Summaries & Approvals",
    shortLabel: "HITL Approvals",
    description:
      "LangGraph summary and email drafting agents gated by Human-in-the-Loop admin approvals.",
  },
  {
    icon: "security",
    title: "Guardrails & Strict Isolation",
    shortLabel: "Guardrails",
    description:
      "Input/output security guardrails with isolated per-user documents, vectors, and chat history.",
  },
];

export const REGISTER_HIGHLIGHTS: readonly AuthHighlightItem[] = [
  {
    icon: "documents",
    title: "Private Multi-Format Ingestion",
    shortLabel: "Multi-Format RAG",
    description:
      "Index PDF, DOCX, TXT, and Markdown files into your own vector namespace with page-level citations.",
  },
  {
    icon: "agents",
    title: "LangGraph Agents & HITL Approvals",
    shortLabel: "LangGraph Agents",
    description:
      "Generate structured document summaries and email drafts with built-in administrator review gates.",
  },
  {
    icon: "security",
    title: "Enterprise Security Guardrails",
    shortLabel: "Private Isolation",
    description:
      "Automatic prompt-injection and secret-leak filtering with isolated user chat history.",
  },
];

export const THEME_VALUES = ["light", "dark", "system"] as const;

export const NAV_ITEM_CONFIG = [
  { href: "/chat", label: "AI Chat", icon: "chat" },
  { href: "/documents", label: "Documents", icon: "documents" },
  { href: "/approvals", label: "Approvals", icon: "approvals" },
  { href: "/feedback", label: "Feedback", icon: "feedback" },
  { href: "/admin", label: "Admin Console", icon: "admin", adminOnly: true },
  { href: "/users", label: "Users", icon: "users", adminOnly: true },
  { href: "/guardrails", label: "Guardrails", icon: "guardrails", adminOnly: true },
  { href: "/profile", label: "Profile", icon: "profile" },
] as const;
