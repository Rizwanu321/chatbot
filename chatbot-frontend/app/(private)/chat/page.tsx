import type { Metadata } from "next";

import { getApiErrorMessage } from "@lib/api-error";
import { getRefreshToken } from "@lib/getRefreshToken";
import getServerSession, { buildAuthCookieHeader } from "@lib/getServerSession";
import { getToken } from "@lib/getToken";
import axios from "@config/axios";

import { ChatWorkspace } from "./components";

export const metadata: Metadata = {
  title: "AI Chat",
};

type ChatPageProps = {
  searchParams?: Promise<{ doc?: string; prompt?: string }>;
};

const ChatPage = async ({ searchParams }: ChatPageProps) => {
  await getServerSession();

  const [resolvedParams, initialData, initialDocuments, initialCapabilities] = await Promise.all([
    searchParams ? searchParams : Promise.resolve(undefined),
    fetchConversations(),
    fetchUserDocuments(),
    fetchChatCapabilities(),
  ]);

  return (
    <ChatWorkspace
      initialData={initialData}
      initialDocuments={initialDocuments}
      initialCapabilities={initialCapabilities}
      initialDocumentId={resolvedParams?.doc ?? null}
      initialPrompt={resolvedParams?.prompt ?? null}
    />
  );
};

export default ChatPage;

// ─── Server-side data fetching ────────────────────────────────────────────────

const fetchConversations = async (search = ""): Promise<ConversationsResponse> => {
  const [token, refreshToken] = await Promise.all([getToken(), getRefreshToken()]);
  const cookieHeader = buildAuthCookieHeader(token, refreshToken);

  const params = new URLSearchParams();
  if (search) params.append("search", search);

  try {
    const query = params.toString();
    const url = query ? `/api/conversations?${query}` : "/api/conversations";
    const { data } = await axios.get<ConversationsResponse>(url, {
      headers: cookieHeader ? { cookie: cookieHeader } : undefined,
    });
    return data;
  } catch (error: unknown) {
    console.error(getApiErrorMessage(error));
    return { conversations: [], total: 0 };
  }
};

const fetchUserDocuments = async (): Promise<DocumentsResponse> => {
  const [token, refreshToken] = await Promise.all([getToken(), getRefreshToken()]);
  const cookieHeader = buildAuthCookieHeader(token, refreshToken);

  const params = new URLSearchParams({
    page: "0",
    size: "100",
  });

  try {
    const { data } = await axios.get<DocumentsResponse>(
      `/api/documents?${params.toString()}`,
      {
        headers: cookieHeader ? { cookie: cookieHeader } : undefined,
      },
    );
    return data;
  } catch (error: unknown) {
    console.error(getApiErrorMessage(error));
    return { documents: [], total: 0 };
  }
};

const fetchChatCapabilities = async (): Promise<ChatCapabilitiesResponse> => {
  const [token, refreshToken] = await Promise.all([getToken(), getRefreshToken()]);
  const cookieHeader = buildAuthCookieHeader(token, refreshToken);

  try {
    const { data } = await axios.get<ChatCapabilitiesResponse>("/api/chat/capabilities", {
      headers: cookieHeader ? { cookie: cookieHeader } : undefined,
    });
    return data;
  } catch (error: unknown) {
    console.error(getApiErrorMessage(error));
    return {
      web_search_available: false,
      web_search_enabled: true,
      default_search_mode: "docs",
      modes: ["docs", "web", "hybrid"],
    };
  }
};
