"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";

import {
  keepPreviousData,
  type QueryFunctionContext,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  ArrowDown,
  FileText,
  Globe,
  History,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  ShieldAlert,
  UploadCloud,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@components/ui/badge";
import { Button } from "@components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@components/ui/select";
import { GUARDRAIL_REASON_META } from "@data";
import { getApiErrorMessage } from "@lib/api-error";
import { streamChat } from "@lib/chat-stream";
import axios from "@config/axios";
import { useDebounce } from "@hooks/use-debounce";

import ChatComposer from "./chat-composer";
import ConversationSidebar from "./conversation-sidebar";
import DeleteChatDialog from "./delete-chat-dialog";
import MessageList from "./message-list";
import UpdateChatDialog from "./update-chat-dialog";

type ConversationsQueryKey = ["conversations", string];
type MessagesQueryKey = ["conversation-messages", string];
type ChatDocsQueryKey = ["chat-documents"];
type ChatCapabilitiesQueryKey = ["chat-capabilities"];

const fetchConversationsClient = async ({
  queryKey,
  signal,
}: QueryFunctionContext<ConversationsQueryKey>): Promise<ConversationsResponse> => {
  const [, search] = queryKey;
  const params = new URLSearchParams();
  if (search) params.append("search", search);
  const query = params.toString();
  const { data } = await axios.get<ConversationsResponse>(
    query ? `/api/conversations?${query}` : "/api/conversations",
    { signal },
  );
  return data;
};

const fetchMessagesClient = async ({
  queryKey,
  signal,
}: QueryFunctionContext<MessagesQueryKey>): Promise<ChatMessageItem[]> => {
  const [, conversationId] = queryKey;
  const { data } = await axios.get<ConversationMessagesResponse>(
    `/api/conversations/${conversationId}/messages`,
    { signal },
  );
  return data?.messages ?? [];
};

const fetchChatDocumentsClient = async ({
  signal,
}: QueryFunctionContext<ChatDocsQueryKey>): Promise<DocumentsResponse> => {
  const params = new URLSearchParams({ page: "0", size: "100" });
  const { data } = await axios.get<DocumentsResponse>(
    `/api/documents?${params.toString()}`,
    { signal },
  );
  return data;
};

const fetchChatCapabilitiesClient = async ({
  signal,
}: QueryFunctionContext<ChatCapabilitiesQueryKey>): Promise<ChatCapabilitiesResponse> => {
  const { data } = await axios.get<ChatCapabilitiesResponse>("/api/chat/capabilities", {
    signal,
  });
  return data;
};

type ChatWorkspaceProps = {
  initialData: ConversationsResponse;
  initialDocuments: DocumentsResponse;
  initialCapabilities: ChatCapabilitiesResponse;
  initialDocumentId: string | null;
  initialPrompt: string | null;
};

type GuardrailNotice = {
  reason: string;
  title: string;
  description: string;
};

function parseInputGuardrailError(message: string): GuardrailNotice | null {
  const match = message.match(/Input guardrail blocked this request \(([^)]+)\)/i);
  if (!match) return null;
  const reason = match[1].trim();
  const meta = GUARDRAIL_REASON_META[reason];
  return {
    reason,
    title: meta ? `${meta.label} Blocked` : `Guardrail Blocked (${reason})`,
    description:
      meta?.description ??
      "Your prompt triggered an input security guardrail. Rephrase your question to ask about your uploaded documents.",
  };
}

const ChatWorkspace = ({
  initialData,
  initialDocuments,
  initialCapabilities,
  initialDocumentId,
  initialPrompt,
}: ChatWorkspaceProps) => {
  const hasInitialAction = Boolean(initialDocumentId || initialPrompt);
  const initialDocReady = Boolean(
    initialDocumentId &&
      initialDocuments.documents.some(
        (doc) => doc.id === initialDocumentId && doc.status === "ready",
      ),
  );
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounce(search);
  const [activeId, setActiveId] = useState<string | null>(
    hasInitialAction ? null : (initialData.conversations[0]?.id ?? null),
  );
  const [selectedDocumentId, setSelectedDocumentId] = useState<string>(
    initialDocReady && initialDocumentId ? initialDocumentId : "all",
  );
  const [searchMode, setSearchMode] = useState<SearchMode>("docs");
  const [localMessages, setLocalMessages] = useState<ChatMessageItem[]>([]);
  const [prefill, setPrefill] = useState<string | null>(
    initialPrompt ? initialPrompt.trim() : null,
  );
  const [renameTarget, setRenameTarget] = useState<ConversationItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ConversationItem | null>(null);
  const [desktopHistoryOpen, setDesktopHistoryOpen] = useState(true);
  const [mobileHistoryOpen, setMobileHistoryOpen] = useState(false);
  const [showScrollDown, setShowScrollDown] = useState(false);
  const [guardrailNotice, setGuardrailNotice] = useState<GuardrailNotice | null>(null);
  const [isStreaming, setIsStreaming] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const isNearBottomRef = useRef(true);
  const forceScrollRef = useRef(false);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!mobileHistoryOpen) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMobileHistoryOpen(false);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [mobileHistoryOpen]);

  useEffect(() => {
    if (hasInitialAction && typeof window !== "undefined") {
      window.history.replaceState(null, "", "/chat");
    }
  }, [hasInitialAction]);

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (typeof window !== "undefined" && window.innerWidth >= 1280) {
          setDesktopHistoryOpen(true);
        } else {
          setMobileHistoryOpen(true);
        }
        window.requestAnimationFrame(() => {
          searchInputRef.current?.focus();
        });
      }
    };
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, []);

  const isInitialQuery = !debouncedSearch;

  const {
    data: convData,
    isLoading: isConvsLoading,
    isError: isConvsError,
    error: convsError,
  } = useQuery<
    ConversationsResponse,
    Error,
    ConversationsResponse,
    ConversationsQueryKey
  >({
    queryKey: ["conversations", debouncedSearch],
    queryFn: fetchConversationsClient,
    initialData: isInitialQuery ? initialData : undefined,
    placeholderData: keepPreviousData,
    retry: 0,
  });

  useEffect(() => {
    if (isConvsError && convsError) {
      toast.error(getApiErrorMessage(convsError, "Failed to load conversations"));
    }
  }, [isConvsError, convsError]);

  const {
    data: docsData,
    isError: isDocsError,
    error: docsError,
  } = useQuery<
    DocumentsResponse,
    Error,
    DocumentsResponse,
    ChatDocsQueryKey
  >({
    queryKey: ["chat-documents"],
    queryFn: fetchChatDocumentsClient,
    initialData: initialDocuments,
    retry: 0,
  });

  useEffect(() => {
    if (isDocsError && docsError) {
      toast.error(getApiErrorMessage(docsError, "Failed to load documents"));
    }
  }, [isDocsError, docsError]);

  const { data: capabilitiesData } = useQuery<
    ChatCapabilitiesResponse,
    Error,
    ChatCapabilitiesResponse,
    ChatCapabilitiesQueryKey
  >({
    queryKey: ["chat-capabilities"],
    queryFn: fetchChatCapabilitiesClient,
    initialData: initialCapabilities,
    retry: 0,
    staleTime: 60_000,
  });

  const webSearchAvailable = Boolean(capabilitiesData?.web_search_available);

  const readyDocuments = useMemo(
    () => (docsData?.documents ?? []).filter((doc) => doc.status === "ready"),
    [docsData],
  );

  const selectedDocumentTitle = useMemo(
    () => readyDocuments.find((doc) => doc.id === selectedDocumentId)?.title ?? null,
    [readyDocuments, selectedDocumentId],
  );

  useEffect(() => {
    if (
      selectedDocumentId !== "all" &&
      !readyDocuments.some((doc) => doc.id === selectedDocumentId)
    ) {
      setSelectedDocumentId("all");
    }
  }, [readyDocuments, selectedDocumentId]);

  const {
    data: fetchedMessages,
    isLoading: isMessagesLoading,
    isError: isMessagesError,
    error: messagesError,
  } = useQuery<ChatMessageItem[], Error, ChatMessageItem[], MessagesQueryKey>({
    queryKey: ["conversation-messages", activeId ?? ""],
    queryFn: fetchMessagesClient,
    enabled: Boolean(activeId),
    retry: 0,
  });

  useEffect(() => {
    if (isMessagesError && messagesError) {
      toast.error(getApiErrorMessage(messagesError, "Failed to load messages"));
    }
  }, [isMessagesError, messagesError]);

  useEffect(() => {
    if (isStreaming) return;
    if (!activeId) {
      setLocalMessages((prev) => (prev.length === 0 ? prev : []));
      return;
    }
    if (fetchedMessages) {
      setLocalMessages(fetchedMessages);
    }
  }, [activeId, fetchedMessages, isStreaming]);

  useEffect(() => {
    if (!scrollRef.current) return;
    if (forceScrollRef.current || isNearBottomRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
      setShowScrollDown(false);
      forceScrollRef.current = false;
    }
  }, [localMessages]);

  const activeConversation = useMemo(
    () => (convData?.conversations ?? []).find((item) => item.id === activeId) ?? null,
    [convData, activeId],
  );

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    isNearBottomRef.current = distanceFromBottom < 120;
    setShowScrollDown(distanceFromBottom > 120);
  };

  const scrollToBottom = () => {
    const el = scrollRef.current;
    if (!el) return;
    isNearBottomRef.current = true;
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  };

  const handleStop = () => {
    abortRef.current?.abort();
  };

  const handleSelectConversation = (id: string) => {
    abortRef.current?.abort();
    setIsStreaming(false);
    setGuardrailNotice(null);
    forceScrollRef.current = true;
    isNearBottomRef.current = true;
    setActiveId(id);
  };

  const handleNewChat = () => {
    abortRef.current?.abort();
    setIsStreaming(false);
    setGuardrailNotice(null);
    setActiveId(null);
    setLocalMessages([]);
  };

  const handleSend = async (question: string, modeOverride?: SearchMode) => {
    if (isStreaming) return;

    const effectiveMode = modeOverride ?? searchMode;
    if (modeOverride) {
      setSearchMode(modeOverride);
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setGuardrailNotice(null);
    setIsStreaming(true);
    forceScrollRef.current = true;
    isNearBottomRef.current = true;

    const previousMessages = localMessages;
    const userMsg: ChatMessageItem = { role: "user", content: question };
    const placeholderAssistant: ChatMessageItem = {
      role: "assistant",
      content: "",
      isStreaming: true,
      streamingLabel: "Connecting...",
    };
    setLocalMessages([...previousMessages, userMsg, placeholderAssistant]);

    let receivedDelta = false;
    let receivedDone = false;

    try {
      await streamChat(
        {
          question,
          conversation_id: activeId ?? undefined,
          document_id:
            effectiveMode !== "web" && selectedDocumentId !== "all"
              ? selectedDocumentId
              : undefined,
          search_mode: effectiveMode,
        },
        {
          onStatus: (statusEvent) => {
            setLocalMessages((prev) => {
              const last = prev[prev.length - 1];
              if (!last || last.role !== "assistant" || !last.isStreaming) return prev;
              return [
                ...prev.slice(0, -1),
                { ...last, streamingLabel: statusEvent.label || last.streamingLabel },
              ];
            });
          },
          onMeta: (meta) => {
            if (meta.agent) {
              setLocalMessages((prev) => {
                const last = prev[prev.length - 1];
                if (!last || last.role !== "assistant" || !last.isStreaming) return prev;
                return [...prev.slice(0, -1), { ...last, agent: meta.agent }];
              });
            }
          },
          onDelta: (text) => {
            receivedDelta = true;
            setLocalMessages((prev) => {
              const last = prev[prev.length - 1];
              if (!last || last.role !== "assistant" || !last.isStreaming) return prev;
              return [
                ...prev.slice(0, -1),
                { ...last, content: `${last.content}${text}`, streamingLabel: undefined },
              ];
            });
          },
          onDone: (data) => {
            receivedDone = true;
            const assistantMsg: ChatMessageItem = {
              id: data.message_id,
              role: "assistant",
              content: data.answer,
              sources: data.sources,
              status: data.status,
              agent: data.agent,
              guardrail_reason: data.guardrail_reason,
              approval_id: data.approval_id,
              approval_status:
                data.approval_status ?? (data.status === "pending_approval" ? "pending" : undefined),
              approval_note: data.approval_note ?? undefined,
              approval_trigger_reason: data.approval_trigger_reason ?? undefined,
              feedback_rating: undefined,
              feedback_note: undefined,
              isStreaming: false,
              streamingLabel: undefined,
            };
            const nextMessages: ChatMessageItem[] = [...previousMessages, userMsg, assistantMsg];
            setLocalMessages(nextMessages);

            if (data.conversation_id) {
              queryClient.setQueryData<ChatMessageItem[]>(
                ["conversation-messages", data.conversation_id],
                nextMessages,
              );
              if (data.conversation_id !== activeId) {
                setActiveId(data.conversation_id);
              }
            }
            queryClient.invalidateQueries({ queryKey: ["conversations"] });
            if (data.status === "pending_approval") {
              queryClient.invalidateQueries({ queryKey: ["approvals"] });
              queryClient.invalidateQueries({ queryKey: ["approvals-pending-count"] });
            }
          },
        },
        controller.signal,
      );
    } catch (error: unknown) {
      const isAbort = error instanceof Error && error.name === "AbortError";
      if (isAbort) {
        if (receivedDelta && !receivedDone) {
          setLocalMessages((prev) => {
            const last = prev[prev.length - 1];
            if (!last || last.role !== "assistant") return prev;
            return [...prev.slice(0, -1), { ...last, isStreaming: false, streamingLabel: undefined }];
          });
        } else if (!receivedDone) {
          setLocalMessages(previousMessages);
          setPrefill(question);
        }
      } else {
        setLocalMessages(previousMessages);
        setPrefill(question);
        const msg = getApiErrorMessage(error, "Failed to send message");
        const parsed = parseInputGuardrailError(msg);
        if (parsed) {
          setGuardrailNotice(parsed);
        }
        toast.error(msg);
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      setIsStreaming(false);
    }
  };

  return (
    <div className="flex min-h-0 flex-1 gap-4 overflow-hidden">
      {/* Desktop Collapsible History Sidebar */}
      {desktopHistoryOpen && (
        <div className="hidden min-h-0 w-[268px] shrink-0 xl:block 2xl:w-[290px]">
          <ConversationSidebar
            variant="panel"
            totalCount={convData?.total ?? convData?.conversations?.length ?? 0}
            conversations={convData?.conversations ?? []}
            activeId={activeId}
            search={search}
            isLoading={isConvsLoading}
            searchInputRef={searchInputRef}
            onSearchChange={setSearch}
            onSelect={handleSelectConversation}
            onNewChat={handleNewChat}
            onRename={(conv) => setRenameTarget(conv)}
            onDelete={(conv) => setDeleteTarget(conv)}
          />
        </div>
      )}

      {/* Mobile / Tablet / Compact-Laptop Slide-Over History Drawer */}
      {mobileHistoryOpen && (
        <div className="fixed inset-0 z-40 flex xl:hidden">
          <div
            aria-hidden="true"
            className="fixed inset-0 bg-black/50 backdrop-blur-sm animate-in fade-in duration-200"
            onClick={() => setMobileHistoryOpen(false)}
          />
          <aside
            aria-label="Conversation history"
            className="relative z-10 h-full w-[86vw] max-w-[340px] border-r border-border bg-background shadow-2xl animate-in slide-in-from-left duration-200"
          >
            <ConversationSidebar
              variant="drawer"
              totalCount={convData?.total ?? convData?.conversations?.length ?? 0}
              onClose={() => setMobileHistoryOpen(false)}
              conversations={convData?.conversations ?? []}
              activeId={activeId}
              search={search}
              isLoading={isConvsLoading}
              searchInputRef={searchInputRef}
              onSearchChange={setSearch}
              onSelect={(id) => {
                handleSelectConversation(id);
                setMobileHistoryOpen(false);
              }}
              onNewChat={() => {
                handleNewChat();
                setMobileHistoryOpen(false);
              }}
              onRename={(conv) => {
                setMobileHistoryOpen(false);
                setRenameTarget(conv);
              }}
              onDelete={(conv) => {
                setMobileHistoryOpen(false);
                setDeleteTarget(conv);
              }}
            />
          </aside>
        </div>
      )}

      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-border/70 bg-card/40 shadow-sm">
        {/* Chat Thread & Knowledge Scope Header */}
        <div className="flex flex-col gap-2 border-b border-border/60 bg-card/70 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:px-4">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 shrink-0 cursor-pointer gap-1.5 px-2.5 text-xs xl:hidden"
              aria-label="Open conversation history"
              onClick={() => setMobileHistoryOpen(true)}
            >
              <History className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Chats</span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="hidden h-8 w-8 shrink-0 cursor-pointer xl:inline-flex"
              aria-label={desktopHistoryOpen ? "Hide conversation history" : "Show conversation history"}
              onClick={() => setDesktopHistoryOpen((prev) => !prev)}
            >
              {desktopHistoryOpen ? (
                <PanelLeftClose className="h-4 w-4" />
              ) : (
                <PanelLeftOpen className="h-4 w-4" />
              )}
            </Button>

            <span className="min-w-0 flex-1 truncate text-sm font-semibold">
              {activeConversation?.title ?? "New conversation"}
            </span>

            {activeId && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 shrink-0 cursor-pointer gap-1 px-2 text-xs"
                onClick={handleNewChat}
              >
                <Plus className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">New</span>
              </Button>
            )}
          </div>

          {searchMode === "web" ? (
            <div className="flex items-center justify-end gap-2">
              <Badge
                variant="outline"
                className="gap-1.5 border-sky-500/30 bg-sky-500/10 text-[11px] font-medium text-sky-700 dark:text-sky-300"
              >
                <Globe className="h-3 w-3" />
                Live Web Scope &middot; Tavily
              </Badge>
            </div>
          ) : readyDocuments.length === 0 ? (
            <div className="flex items-center justify-between gap-2 sm:justify-end">
              <Badge variant="warning" className="text-[11px]">
                0 indexed docs
              </Badge>
              <Button asChild variant="outline" size="sm" className="h-8 text-xs">
                <Link href="/documents">
                  <UploadCloud className="h-3.5 w-3.5" />
                  Upload
                </Link>
              </Button>
            </div>
          ) : (
            <div className="flex w-full items-center gap-1.5 sm:w-auto">
              <Select
                value={selectedDocumentId}
                onValueChange={(value) => setSelectedDocumentId(value)}
              >
                <SelectTrigger className="h-8 w-full text-xs sm:w-[220px] md:w-[250px]">
                  <div className="flex items-center gap-1.5 truncate">
                    <FileText className="h-3.5 w-3.5 shrink-0 text-indigo-500" />
                    <SelectValue placeholder="All Ready Documents" />
                  </div>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">
                    All Ready Documents ({readyDocuments.length})
                  </SelectItem>
                  {readyDocuments.map((doc) => (
                    <SelectItem key={doc.id} value={doc.id}>
                      {doc.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              {selectedDocumentId !== "all" && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 shrink-0 cursor-pointer"
                  aria-label="Reset document filter"
                  onClick={() => setSelectedDocumentId("all")}
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
              )}
            </div>
          )}
        </div>

        <div
          ref={scrollRef}
          onScroll={handleScroll}
          className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain"
        >
          <MessageList
            messages={localMessages}
            conversationId={activeId}
            isLoading={Boolean(activeId) && isMessagesLoading && localMessages.length === 0}
            isSending={isStreaming}
            searchMode={searchMode}
            webSearchAvailable={webSearchAvailable}
            onSuggestionClick={(prompt) => setPrefill(prompt)}
            onSearchWebFallback={(question) => void handleSend(question, "web")}
          />
        </div>

        {showScrollDown && (
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={scrollToBottom}
            aria-label="Scroll to latest message"
            className="absolute bottom-28 right-5 z-20 h-9 w-9 rounded-full bg-background/95 shadow-md backdrop-blur"
          >
            <ArrowDown className="h-4 w-4" />
          </Button>
        )}

        {guardrailNotice && (
          <div className="mx-auto w-full max-w-3xl px-4 pb-2 sm:px-6">
            <div
              role="alert"
              className="flex items-start justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive shadow-sm"
            >
              <div className="flex items-start gap-2.5">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="destructive" className="text-[11px]">
                      {guardrailNotice.title}
                    </Badge>
                    <span className="text-xs font-medium">
                      Your prompt was restored below so you can rephrase it.
                    </span>
                  </div>
                  <p className="text-xs text-destructive/90">
                    {guardrailNotice.description}
                  </p>
                </div>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-6 w-6 shrink-0 text-destructive hover:bg-destructive/15 hover:text-destructive"
                aria-label="Dismiss guardrail alert"
                onClick={() => setGuardrailNotice(null)}
              >
                <X className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        )}

        <ChatComposer
          isSending={isStreaming}
          searchMode={searchMode}
          webSearchAvailable={webSearchAvailable}
          selectedDocumentTitle={selectedDocumentTitle}
          prefillQuestion={prefill}
          onSearchModeChange={setSearchMode}
          onPrefillConsumed={() => setPrefill(null)}
          onSend={(question) => void handleSend(question)}
          onStop={handleStop}
        />
      </div>

      {renameTarget && (
        <UpdateChatDialog
          conversation={renameTarget}
          open={Boolean(renameTarget)}
          setOpen={(open) => !open && setRenameTarget(null)}
        />
      )}

      {deleteTarget && (
        <DeleteChatDialog
          conversation={deleteTarget}
          open={Boolean(deleteTarget)}
          setOpen={(open) => !open && setDeleteTarget(null)}
          onDeleted={(deletedId) => {
            if (activeId === deletedId) {
              setActiveId(null);
              setLocalMessages([]);
            }
          }}
        />
      )}
    </div>
  );
};

export default ChatWorkspace;
