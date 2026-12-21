export const CHAT_SUGGESTIONS = [
  "Summarize the key takeaways from my uploaded documents",
  "List the important deadlines or compliance policies in my files",
  "What action items or recommendations are mentioned in my documents?",
] as const;

export const WEB_CHAT_SUGGESTIONS = [
  "What are the latest updates on enterprise RAG best practices?",
  "Compare Tavily, Brave Search, and Exa for AI agent web search",
  "Summarize recent announcements from OpenAI and Anthropic",
] as const;

export const CHAT_SEARCH_MODES: readonly {
  value: SearchMode;
  label: string;
  description: string;
  placeholder: string;
}[] = [
  {
    value: "docs",
    label: "Docs",
    description: "Search only your private uploaded documents",
    placeholder: "Ask anything about your uploaded documents...",
  },
  {
    value: "web",
    label: "Web",
    description: "Search the live web with Tavily and cite sources",
    placeholder: "Search the live web with citations...",
  },
  {
    value: "hybrid",
    label: "Hybrid",
    description: "Combine your private documents with live web search",
    placeholder: "Ask across your documents and the live web...",
  },
] as const;

export const FEEDBACK_QUICK_REASONS = [
  "Inaccurate",
  "Wrong document",
  "Incomplete",
] as const;

export const AGENT_LABELS: Record<string, string> = {
  summary_agent: "Summary",
  rag_qa: "Doc Q&A",
  web_search_agent: "Web Search",
  hybrid_search_agent: "Docs + Web",
  email_agent: "Email",
};
