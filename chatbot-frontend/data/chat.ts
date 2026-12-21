export const CHAT_SUGGESTIONS = [
  "Summarize the key takeaways from my uploaded documents",
  "List the important deadlines or compliance policies in my files",
  "What action items or recommendations are mentioned in my documents?",
] as const;

export const FEEDBACK_QUICK_REASONS = [
  "Inaccurate",
  "Wrong document",
  "Incomplete",
] as const;

export const AGENT_LABELS: Record<string, string> = {
  summary_agent: "Summary",
  rag_qa: "Doc Q&A",
  email_agent: "Email",
};
