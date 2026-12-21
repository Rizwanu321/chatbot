"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";

import { zodResolver } from "@hookform/resolvers/zod";
import {
  type QueryFunctionContext,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  AlertTriangle,
  BookOpen,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  ExternalLink,
  Eye,
  FileText,
  Globe,
  Loader2,
  ShieldAlert,
  ThumbsDown,
  ThumbsUp,
  User,
  XCircle,
} from "lucide-react";
import { useForm } from "react-hook-form";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { toast } from "sonner";

import { Badge } from "@components/ui/badge";
import { Button } from "@components/ui/button";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormMessage,
} from "@components/ui/form";
import { Input } from "@components/ui/input";
import { Skeleton } from "@components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@components/ui/tooltip";
import { DocumentPreviewDialog } from "@components/common/document-preview-dialog";
import { type InlineFeedbackInput, InlineFeedbackSchema } from "@schemas/feedback";
import {
  AGENT_LABELS,
  APPROVAL_TRIGGER_META,
  CHAT_SUGGESTIONS,
  FEEDBACK_QUICK_REASONS,
  GUARDRAIL_REASON_META,
  WEB_CHAT_SUGGESTIONS,
} from "@data";
import { getApiErrorMessage } from "@lib/api-error";
import { cn, formatRelativeDate } from "@lib/utils";
import axios from "@config/axios";

type MessageListProps = {
  messages: ChatMessageItem[];
  conversationId: string | null;
  isLoading: boolean;
  isSending: boolean;
  searchMode: SearchMode;
  webSearchAvailable: boolean;
  onSuggestionClick: (suggestion: string) => void;
  onSearchWebFallback?: (question: string) => void;
};

function isSafeHttpUrl(url?: string | null): url is string {
  return typeof url === "string" && /^https?:\/\//i.test(url.trim());
}

function isWebSource(src: ChatSource): boolean {
  return src.source_type === "web" || (!src.document_id && isSafeHttpUrl(src.url));
}

type GroupedDocumentRef = {
  key: string;
  documentId: string;
  title: string;
  pages: number[];
  indices: number[];
};

const CODE_SEGMENT_RE = /(```[\s\S]*?```|`[^`\n]+`)/g;
const INLINE_CITATION_RE =
  /(?:\[|【)\s*(?:(?:Sources?|Docs?|Refs?)\s*)?(\d+(?:\s*[-–]\s*\d+)?(?:\s*,\s*(?:(?:Sources?|Docs?|Refs?)\s*)?\d+(?:\s*[-–]\s*\d+)?)*)\s*(?:\]|】)(?!\()/gi;

function linkifyCitations(markdown: string, validIndices: Set<number>): string {
  if (!markdown || validIndices.size === 0) return markdown;

  return markdown
    .split(CODE_SEGMENT_RE)
    .map((segment, segmentIdx) => {
      if (segmentIdx % 2 === 1) return segment;
      return segment.replace(INLINE_CITATION_RE, (fullMatch, group: string) => {
        const parsed: number[] = [];
        const seen = new Set<number>();

        for (const rawPart of group.split(",")) {
          const part = rawPart
            .trim()
            .replace(/^(?:Sources?|Docs?|Refs?)\s*/i, "")
            .trim();
          const rangeMatch = part.match(/^(\d+)\s*[-–]\s*(\d+)$/);
          if (rangeMatch) {
            const start = Number(rangeMatch[1]);
            const end = Number(rangeMatch[2]);
            if (start <= end && end - start <= 25) {
              for (let n = start; n <= end; n += 1) {
                if (validIndices.has(n) && !seen.has(n)) {
                  seen.add(n);
                  parsed.push(n);
                }
              }
            } else {
              for (const n of [start, end]) {
                if (validIndices.has(n) && !seen.has(n)) {
                  seen.add(n);
                  parsed.push(n);
                }
              }
            }
          } else if (/^\d+$/.test(part)) {
            const n = Number(part);
            if (validIndices.has(n) && !seen.has(n)) {
              seen.add(n);
              parsed.push(n);
            }
          }
        }

        if (parsed.length === 0) return fullMatch;
        return parsed.map((n) => `[${n}](#citation-${n})`).join(" ");
      });
    })
    .join("");
}

type DocumentDetailKey = ["document-detail", string];

const fetchDocumentDetail = async ({
  queryKey,
  signal,
}: QueryFunctionContext<DocumentDetailKey>): Promise<DocumentDetail> => {
  const [, id] = queryKey;
  const { data } = await axios.get<DocumentDetail>(`/api/documents/${id}`, {
    signal,
  });
  return data;
};

function MessageSources({
  sources,
  content,
  excerptsOpen,
  onExcerptsOpenChange,
  activeCitationIndex,
}: {
  sources: ChatSource[];
  content: string;
  excerptsOpen: boolean;
  onExcerptsOpenChange: (open: boolean) => void;
  activeCitationIndex: number | null;
}) {
  const [previewTarget, setPreviewTarget] = useState<{
    documentId: string;
    title: string;
    page?: number;
  } | null>(null);
  const passageRefs = useRef<Record<number, HTMLDivElement | null>>({});

  useEffect(() => {
    if (!excerptsOpen || activeCitationIndex === null) return;
    passageRefs.current[activeCitationIndex]?.scrollIntoView({
      behavior: "smooth",
      block: "nearest",
    });
  }, [excerptsOpen, activeCitationIndex]);

  const hasInlineCitations = useMemo(
    () => /(?:\[|【)(?:(?:Sources?|Docs?|Refs?)\s*)?\d+/i.test(content),
    [content],
  );

  const docSources = useMemo(
    () => sources.filter((src) => !isWebSource(src)),
    [sources],
  );

  const webSources = useMemo(
    () => sources.filter((src) => isWebSource(src)),
    [sources],
  );

  const groupedDocs = useMemo<GroupedDocumentRef[]>(() => {
    const map = new Map<string, GroupedDocumentRef>();
    for (const src of docSources) {
      const title = src.title || "Untitled Document";
      const key = src.document_id || title;
      const pageNum = typeof src.page === "number" ? src.page : null;
      const existing = map.get(key);
      if (existing) {
        if (pageNum !== null && !existing.pages.includes(pageNum)) {
          existing.pages.push(pageNum);
          existing.pages.sort((a, b) => a - b);
        }
        existing.indices.push(src.index);
      } else {
        map.set(key, {
          key,
          documentId: src.document_id,
          title,
          pages: pageNum !== null ? [pageNum] : [],
          indices: [src.index],
        });
      }
    }
    return Array.from(map.values());
  }, [docSources]);

  const activeDocId = previewTarget?.documentId ?? "";
  const {
    data: previewDetail,
    isLoading: isPreviewLoading,
    isError: isPreviewError,
    error: previewError,
  } = useQuery<DocumentDetail, Error, DocumentDetail, DocumentDetailKey>({
    queryKey: ["document-detail", activeDocId],
    queryFn: fetchDocumentDetail,
    enabled: Boolean(activeDocId),
    retry: 0,
  });

  useEffect(() => {
    if (isPreviewError && previewError && previewTarget) {
      toast.error(getApiErrorMessage(previewError, "Could not open document"));
      setPreviewTarget(null);
    }
  }, [isPreviewError, previewError, previewTarget]);

  useEffect(() => {
    if (
      previewTarget &&
      previewDetail &&
      previewDetail.id === previewTarget.documentId &&
      !previewDetail.view_url &&
      !previewDetail.download_url
    ) {
      toast.error("Preview URL is unavailable for this document.");
      setPreviewTarget(null);
    }
  }, [previewTarget, previewDetail]);

  const handlePreviewDocument = (doc: GroupedDocumentRef) => {
    setPreviewTarget({
      documentId: doc.documentId,
      title: doc.title,
      page: doc.pages[0],
    });
  };

  if (!sources.length) return null;

  return (
    <div className="mt-3 space-y-2 border-t border-border/50 pt-3">
      {/* Always-visible Referenced Document Chips */}
      {groupedDocs.length > 0 && (
        <div className="space-y-1.5">
          <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            <BookOpen className="h-3.5 w-3.5 text-indigo-500" />
            Source {groupedDocs.length === 1 ? "Document" : "Documents"}
          </p>

          <div className="flex flex-wrap gap-1.5">
            {groupedDocs.map((doc) => {
              const isOpening =
                isPreviewLoading && previewTarget?.documentId === doc.documentId;
              const canOpen = Boolean(doc.documentId);
              return (
                <button
                  key={doc.key}
                  type="button"
                  disabled={!canOpen || isOpening}
                  onClick={() => canOpen && handlePreviewDocument(doc)}
                  title={
                    canOpen
                      ? doc.pages.length > 0
                        ? `Preview ${doc.title} (pages ${doc.pages.join(", ")})`
                        : `Preview ${doc.title}`
                      : doc.title
                  }
                  className={cn(
                    "inline-flex max-w-full items-center gap-1.5 rounded-lg border border-indigo-500/25 bg-indigo-500/10 px-2.5 py-1 text-xs font-medium text-indigo-700 transition-colors dark:text-indigo-300",
                    canOpen
                      ? "cursor-pointer hover:border-indigo-500/50 hover:bg-indigo-500/20"
                      : "cursor-default",
                  )}
                >
                  <FileText className="h-3.5 w-3.5 shrink-0 text-indigo-500" />
                  <span className="max-w-[210px] truncate">{doc.title}</span>
                  {doc.pages.length > 0 && (
                    <span className="shrink-0 rounded bg-background/80 px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground">
                      p. {doc.pages.join(", ")}
                    </span>
                  )}
                  {canOpen &&
                    (isOpening ? (
                      <Loader2 className="h-3 w-3 shrink-0 animate-spin" />
                    ) : (
                      <Eye className="h-3 w-3 shrink-0 opacity-70" />
                    ))}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Always-visible Web Source Chips */}
      {webSources.length > 0 && (
        <div className="space-y-1.5">
          <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            <Globe className="h-3.5 w-3.5 text-sky-500" />
            Web {webSources.length === 1 ? "Source" : "Sources"}
          </p>

          <div className="flex flex-wrap gap-1.5">
            {webSources.map((src) => {
              const safeUrl = isSafeHttpUrl(src.url) ? src.url : null;
              const chipLabel = src.title || src.domain || "Web Source";
              const chipBody = (
                <>
                  <Globe className="h-3.5 w-3.5 shrink-0 text-sky-500" />
                  <span className="max-w-[200px] truncate">{chipLabel}</span>
                  {src.domain && (
                    <span className="shrink-0 rounded bg-background/80 px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground">
                      {src.domain}
                    </span>
                  )}
                  {safeUrl && <ExternalLink className="h-3 w-3 shrink-0 opacity-70" />}
                </>
              );

              if (safeUrl) {
                return (
                  <a
                    key={`web-${src.index}-${safeUrl}`}
                    href={safeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={`Open ${chipLabel} (${safeUrl})`}
                    className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-sky-500/25 bg-sky-500/10 px-2.5 py-1 text-xs font-medium text-sky-700 transition-colors hover:border-sky-500/50 hover:bg-sky-500/20 dark:text-sky-300"
                  >
                    {chipBody}
                  </a>
                );
              }
              return (
                <span
                  key={`web-${src.index}`}
                  className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-sky-500/25 bg-sky-500/10 px-2.5 py-1 text-xs font-medium text-sky-700 dark:text-sky-300"
                >
                  {chipBody}
                </span>
              );
            })}
          </div>
        </div>
      )}

      {/* Expandable Verbatim Excerpts */}
      <div className="rounded-lg border border-border/70 bg-background/70">
        <button
          type="button"
          onClick={() => onExcerptsOpenChange(!excerptsOpen)}
          className="flex w-full items-center justify-between px-3 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
        >
          <span>
            {excerptsOpen
              ? hasInlineCitations
                ? `Hide cited passages (${sources.length})`
                : `Hide source passages (${sources.length})`
              : hasInlineCitations
                ? `View cited passages (${sources.length})`
                : `View source passages (${sources.length})`}
          </span>
          {excerptsOpen ? (
            <ChevronUp className="h-3.5 w-3.5" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" />
          )}
        </button>

        {excerptsOpen && (
          <div className="space-y-2 border-t border-border/60 p-3">
            {sources.map((src) => {
              const web = isWebSource(src);
              const safeUrl = web && isSafeHttpUrl(src.url) ? src.url : null;
              const isHighlighted = activeCitationIndex === src.index;
              return (
                <div
                  key={`${src.document_id || src.url || "src"}-${src.index}`}
                  ref={(el) => {
                    passageRefs.current[src.index] = el;
                  }}
                  className={cn(
                    "rounded-md border p-2.5 text-xs transition-colors",
                    isHighlighted
                      ? web
                        ? "border-sky-500 bg-sky-500/10 ring-1 ring-sky-500/40"
                        : "border-indigo-500 bg-indigo-500/10 ring-1 ring-indigo-500/40"
                      : "border-border/60 bg-muted/30",
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 font-medium">
                    <span className="flex min-w-0 items-center gap-1.5 truncate">
                      {web ? (
                        <Globe className="h-3.5 w-3.5 shrink-0 text-sky-500" />
                      ) : (
                        <FileText className="h-3.5 w-3.5 shrink-0 text-indigo-500" />
                      )}
                      <span
                        className={cn(
                          "rounded px-1.5 py-0.5 font-mono text-[11px] font-semibold",
                          web
                            ? "bg-sky-500/15 text-sky-700 dark:text-sky-300"
                            : "bg-indigo-500/15 text-indigo-700 dark:text-indigo-300",
                        )}
                      >
                        [{src.index}]
                      </span>
                      {safeUrl ? (
                        <a
                          href={safeUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="truncate hover:underline"
                        >
                          {src.title || src.domain || "Web Source"}
                        </a>
                      ) : (
                        <span className="truncate">
                          {src.title || (web ? "Web Source" : "Untitled Document")}
                        </span>
                      )}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {typeof src.score === "number" && src.score > 0 ? (
                        <Badge variant="secondary" className="text-[10px]">
                          {Math.round(src.score * 100)}% match
                        </Badge>
                      ) : (
                        src.score == null &&
                        src.retrieval_mode === "sequential" && (
                          <Badge variant="secondary" className="text-[10px]">
                            Document excerpt
                          </Badge>
                        )
                      )}
                      {web ? (
                        safeUrl ? (
                          <a
                            href={safeUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex shrink-0 items-center gap-1 rounded-md border border-sky-500/30 bg-sky-500/10 px-1.5 py-0.5 text-[10px] font-medium text-sky-700 hover:bg-sky-500/20 dark:text-sky-300"
                          >
                            {src.domain || "Open"}
                            <ExternalLink className="h-2.5 w-2.5" />
                          </a>
                        ) : (
                          src.domain && (
                            <Badge variant="outline" className="shrink-0 text-[10px]">
                              {src.domain}
                            </Badge>
                          )
                        )
                      ) : (
                        typeof src.page === "number" && (
                          <Badge variant="outline" className="shrink-0 text-[10px]">
                            Page {src.page}
                          </Badge>
                        )
                      )}
                    </div>
                  </div>
                  {src.excerpt && (
                    <p className="mt-1.5 text-[11px] leading-relaxed text-muted-foreground">
                      &ldquo;{src.excerpt}&rdquo;
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {previewTarget && (
        <DocumentPreviewDialog
          open={Boolean(previewTarget)}
          onOpenChange={(open) => {
            if (!open) {
              setPreviewTarget(null);
            }
          }}
          title={previewTarget.title}
          document={
            previewDetail && previewDetail.id === previewTarget.documentId
              ? previewDetail
              : null
          }
          initialPage={previewTarget.page}
          isLoading={isPreviewLoading}
        />
      )}
    </div>
  );
}

function getFooterLabel(msg: ChatMessageItem): string {
  const timeSuffix = msg.created_at ? ` · ${formatRelativeDate(msg.created_at)}` : "";

  if (msg.status === "no_evidence") {
    if (msg.agent === "web_search_agent") {
      return `No web results found${timeSuffix}`;
    }
    if (msg.agent === "hybrid_search_agent") {
      return `Not found in documents or web${timeSuffix}`;
    }
    return `Not found in uploaded documents${timeSuffix}`;
  }
  if (msg.status === "guardrail_blocked") {
    return `Blocked by guardrail${timeSuffix}`;
  }
  if (msg.status === "pending_approval") {
    return `Pending admin approval${timeSuffix}`;
  }
  if (msg.status === "approval_rejected" || msg.approval_status === "rejected") {
    return `Rejected by admin${timeSuffix}`;
  }

  const allSources = msg.sources ?? [];
  const docCount = new Set(
    allSources
      .filter((src) => !isWebSource(src))
      .map((src) => src.document_id || src.title)
      .filter(Boolean),
  ).size;
  const webCount = new Set(
    allSources
      .filter((src) => isWebSource(src))
      .map((src) => src.url || src.title)
      .filter(Boolean),
  ).size;

  if (docCount > 0 && webCount > 0) {
    return `Grounded in ${docCount} ${docCount === 1 ? "document" : "documents"} & ${webCount} web ${webCount === 1 ? "source" : "sources"}${timeSuffix}`;
  }
  if (webCount > 0) {
    return `Grounded in ${webCount} web ${webCount === 1 ? "source" : "sources"}${timeSuffix}`;
  }
  if (docCount > 0) {
    return `Grounded in ${docCount} ${docCount === 1 ? "document" : "documents"}${timeSuffix}`;
  }

  if (msg.approval_status === "approved") {
    return `Approved by admin${timeSuffix}`;
  }

  return msg.created_at ? formatRelativeDate(msg.created_at) : "Response";
}

function AssistantMessageBody({
  msg,
  precedingQuestion,
  onSearchWebFallback,
}: {
  msg: ChatMessageItem;
  precedingQuestion?: string;
  onSearchWebFallback?: (question: string) => void;
}) {
  const [excerptsOpen, setExcerptsOpen] = useState(false);
  const [activeCitationIndex, setActiveCitationIndex] = useState<number | null>(null);

  useEffect(() => {
    if (activeCitationIndex === null) return;
    if (!excerptsOpen) {
      setActiveCitationIndex(null);
      return;
    }
    const timer = window.setTimeout(() => {
      setActiveCitationIndex(null);
    }, 3000);
    return () => window.clearTimeout(timer);
  }, [activeCitationIndex, excerptsOpen]);

  const sourcesByIndex = useMemo(() => {
    const map = new Map<number, ChatSource>();
    for (const src of msg.sources ?? []) {
      map.set(src.index, src);
    }
    return map;
  }, [msg.sources]);

  const renderedContent = useMemo(
    () => linkifyCitations(msg.content, new Set(sourcesByIndex.keys())),
    [msg.content, sourcesByIndex],
  );

  const showSources =
    !msg.isStreaming &&
    (!msg.status || msg.status === "answered") &&
    msg.sources &&
    msg.sources.length > 0;

  if (msg.isStreaming && !msg.content) {
    return (
      <div className="flex items-center gap-3 py-0.5">
        <div className="flex items-center gap-1.5">
          <span className="h-2 w-2 animate-bounce rounded-full bg-indigo-500 [animation-delay:-0.3s]" />
          <span className="h-2 w-2 animate-bounce rounded-full bg-indigo-500 [animation-delay:-0.15s]" />
          <span className="h-2 w-2 animate-bounce rounded-full bg-indigo-500" />
        </div>
        <span className="text-xs text-muted-foreground">
          {msg.streamingLabel || "Thinking..."}
        </span>
      </div>
    );
  }

  return (
    <>
      <div className="prose prose-sm dark:prose-invert max-w-none break-words leading-relaxed">
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          components={{
            table: ({ children, className }) => (
              <div className="my-2 w-full overflow-x-auto">
                <table className={className}>{children}</table>
              </div>
            ),
            a: ({ href, children, className, title }) => {
              if (href?.startsWith("#citation-")) {
                const idx = Number(href.slice("#citation-".length));
                const src = Number.isInteger(idx) ? sourcesByIndex.get(idx) : undefined;
                if (src) {
                  const web = isWebSource(src);
                  const badgeLabel = web
                    ? src.domain || "Web Source"
                    : typeof src.page === "number"
                      ? `Page ${src.page}`
                      : "Document";
                  return (
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          aria-label={`View source ${idx}: ${src.title || (web ? "Web Source" : "Untitled Document")}, ${badgeLabel}`}
                          onClick={() => {
                            setExcerptsOpen(true);
                            setActiveCitationIndex(idx);
                          }}
                          className={cn(
                            "mx-0.5 inline-flex items-center rounded px-1.5 py-0.5 align-baseline font-mono text-[11px] font-semibold leading-none transition-colors",
                            web
                              ? "bg-sky-500/15 text-sky-700 hover:bg-sky-500/25 dark:text-sky-300"
                              : "bg-indigo-500/15 text-indigo-700 hover:bg-indigo-500/25 dark:text-indigo-300",
                          )}
                        >
                          [{idx}]
                        </button>
                      </TooltipTrigger>
                      <TooltipContent side="top" className="max-w-xs space-y-1 p-2.5 text-left">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate font-semibold text-foreground">
                            {src.title || (web ? "Web Source" : "Untitled Document")}
                          </span>
                          <span className="shrink-0 text-[10px] font-medium text-muted-foreground">
                            {badgeLabel}
                          </span>
                        </div>
                        {src.excerpt && (
                          <p className="text-[11px] leading-relaxed text-muted-foreground">
                            &ldquo;{src.excerpt.slice(0, 160)}
                            {src.excerpt.length > 160 ? "..." : ""}&rdquo;
                          </p>
                        )}
                        <p
                          className={cn(
                            "text-[10px] font-medium",
                            web
                              ? "text-sky-600 dark:text-sky-400"
                              : "text-indigo-600 dark:text-indigo-400",
                          )}
                        >
                          {web ? "Click to inspect web snippet" : "Click to view full passage"}
                        </p>
                      </TooltipContent>
                    </Tooltip>
                  );
                }
              }
              return (
                <a
                  href={href}
                  title={title}
                  className={className}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {children}
                </a>
              );
            },
          }}
        >
          {renderedContent}
        </ReactMarkdown>
        {msg.isStreaming && (
          <span
            aria-hidden="true"
            className="ml-1 inline-block h-3.5 w-1.5 animate-pulse rounded-sm bg-indigo-500 align-middle"
          />
        )}
      </div>

      {!msg.isStreaming && (
        <StatusBanner
          status={msg.status}
          agent={msg.agent}
          approvalId={msg.approval_id}
          approvalStatus={msg.approval_status}
          approvalNote={msg.approval_note}
          approvalTriggerReason={msg.approval_trigger_reason}
          guardrailReason={msg.guardrail_reason}
          precedingQuestion={precedingQuestion}
          onSearchWebFallback={onSearchWebFallback}
        />
      )}

      {showSources && msg.sources && (
        <MessageSources
          sources={msg.sources}
          content={msg.content}
          excerptsOpen={excerptsOpen}
          onExcerptsOpenChange={setExcerptsOpen}
          activeCitationIndex={activeCitationIndex}
        />
      )}
    </>
  );
}

function StatusBanner({
  status,
  agent,
  approvalId,
  approvalStatus,
  approvalNote,
  approvalTriggerReason,
  guardrailReason,
  precedingQuestion,
  onSearchWebFallback,
}: {
  status?: string;
  agent?: string;
  approvalId?: string;
  approvalStatus?: "pending" | "approved" | "rejected";
  approvalNote?: string;
  approvalTriggerReason?: string;
  guardrailReason?: string;
  precedingQuestion?: string;
  onSearchWebFallback?: (question: string) => void;
}) {
  if (status === "pending_approval") {
    const triggerLabel = approvalTriggerReason
      ? APPROVAL_TRIGGER_META[approvalTriggerReason]?.label
      : null;
    return (
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
        <div className="flex items-center gap-2">
          <Clock className="h-4 w-4 shrink-0" />
          <span>
            Approval requested{approvalId ? ` (#${approvalId.slice(0, 8)})` : ""}
            {triggerLabel ? ` · ${triggerLabel}` : ""}.
          </span>
        </div>
        <Link
          href="/approvals"
          className="inline-flex items-center gap-1 font-semibold underline-offset-4 hover:underline"
        >
          View in Approvals
          <ExternalLink className="h-3 w-3" />
        </Link>
      </div>
    );
  }

  if (status === "approval_rejected" || approvalStatus === "rejected") {
    return (
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
        <div className="flex items-start gap-2">
          <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <span className="font-medium">Rejected by administrator.</span>
            {approvalNote && <p className="mt-0.5 opacity-90">Note: {approvalNote}</p>}
          </div>
        </div>
        <Link
          href="/approvals"
          className="inline-flex items-center gap-1 font-semibold underline-offset-4 hover:underline"
        >
          View in Approvals
          <ExternalLink className="h-3 w-3" />
        </Link>
      </div>
    );
  }

  if (approvalStatus === "approved") {
    return (
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
        <div className="flex items-start gap-2">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <span className="font-medium">Approved by administrator.</span>
            {approvalNote && <p className="mt-0.5 opacity-90">Note: {approvalNote}</p>}
          </div>
        </div>
        <Link
          href="/approvals"
          className="inline-flex items-center gap-1 font-semibold underline-offset-4 hover:underline"
        >
          View record
          <ExternalLink className="h-3 w-3" />
        </Link>
      </div>
    );
  }

  if (!status || status === "answered") return null;

  if (status === "guardrail_blocked") {
    const meta = guardrailReason ? GUARDRAIL_REASON_META[guardrailReason] : undefined;
    const message = meta
      ? `${meta.label}: ${meta.description}`
      : "Blocked by security guardrail.";
    return (
      <div className="mt-2 flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
        <ShieldAlert className="h-4 w-4 shrink-0" />
        <span>{message}</span>
      </div>
    );
  }

  if (status === "no_evidence") {
    const canFallbackToWeb =
      Boolean(onSearchWebFallback && precedingQuestion) &&
      agent !== "web_search_agent" &&
      agent !== "hybrid_search_agent";
    const noEvidenceMessage =
      agent === "web_search_agent"
        ? "No matching results found on the live web."
        : agent === "hybrid_search_agent"
          ? "No matching passages found in your documents or on the live web."
          : "No matching passages found in your uploaded documents.";

    return (
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
        <div className="flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{noEvidenceMessage}</span>
        </div>
        {canFallbackToWeb && precedingQuestion && onSearchWebFallback && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onSearchWebFallback(precedingQuestion)}
            className="h-7 cursor-pointer gap-1.5 border-sky-500/30 bg-sky-500/10 text-[11px] font-medium text-sky-700 hover:bg-sky-500/20 hover:text-sky-800 dark:text-sky-300 dark:hover:text-sky-200"
          >
            <Globe className="h-3 w-3" />
            Search the web instead
          </Button>
        )}
      </div>
    );
  }

  return null;
}

const MessageList = ({
  messages,
  conversationId,
  isLoading,
  isSending,
  searchMode,
  webSearchAvailable,
  onSuggestionClick,
  onSearchWebFallback,
}: MessageListProps) => {
  const queryClient = useQueryClient();
  const [localVotes, setLocalVotes] = useState<Record<string, number | null>>({});
  const [downvoteKey, setDownvoteKey] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const downvoteForm = useForm<InlineFeedbackInput>({
    resolver: zodResolver(InlineFeedbackSchema),
    defaultValues: { note: "" },
  });

  const downvoteNoteValue = downvoteForm.watch("note") ?? "";

  useEffect(() => {
    setLocalVotes({});
    setDownvoteKey(null);
    downvoteForm.reset({ note: "" });
    setCopiedKey(null);
  }, [conversationId, downvoteForm]);

  const handleCopyAnswer = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      toast.success("Copied to clipboard");
      setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 2000);
    } catch {
      toast.error("Could not copy text");
    }
  };

  const feedbackMutation = useMutation<
    unknown,
    unknown,
    {
      voteKey: string;
      rating: number;
      message_id?: number;
      conversation_id?: string;
      document_id?: string;
      note: string;
    },
    { voteKey: string; previousVote: number | null }
  >({
    mutationFn: ({ rating, message_id, conversation_id, document_id, note }) =>
      axios.post("/api/feedback", {
        rating,
        message_id,
        conversation_id,
        document_id,
        note,
      }),
    onMutate: (variables) => {
      const previousVote = localVotes[variables.voteKey] ?? null;
      setLocalVotes((prev) => ({ ...prev, [variables.voteKey]: variables.rating }));
      return { voteKey: variables.voteKey, previousVote };
    },
    onSuccess: (_res, variables) => {
      if (conversationId && variables.message_id) {
        queryClient.setQueryData<ChatMessageItem[]>(
          ["conversation-messages", conversationId],
          (prev) =>
            prev
              ? prev.map((m) =>
                  m.id === variables.message_id
                    ? { ...m, feedback_rating: variables.rating, feedback_note: variables.note }
                    : m,
                )
              : prev,
        );
      }
      queryClient.invalidateQueries({ queryKey: ["feedback"] });
      setDownvoteKey(null);
      downvoteForm.reset({ note: "" });
      toast.success("Feedback saved. Thank you!");
    },
    onError: (error: unknown, _variables, context) => {
      if (context) {
        setLocalVotes((prev) => ({
          ...prev,
          [context.voteKey]: context.previousVote,
        }));
      }
      toast.error(getApiErrorMessage(error));
    },
  });

  if (isLoading) {
    return (
      <div className="mx-auto max-w-3xl space-y-4 p-4 sm:p-6">
        {Array.from({ length: 4 }).map((_, idx) => (
          <div
            key={idx}
            className={cn("flex gap-3", idx % 2 === 0 ? "justify-end" : "justify-start")}
          >
            <Skeleton className="h-20 w-3/4 max-w-xl rounded-2xl" />
          </div>
        ))}
      </div>
    );
  }

  if (messages.length === 0 && !isSending) {
    const isWebMode = searchMode === "web";
    const isHybridMode = searchMode === "hybrid";
    const suggestions = isWebMode ? WEB_CHAT_SUGGESTIONS : CHAT_SUGGESTIONS;

    return (
      <div className="flex h-full flex-col items-center justify-center p-6 text-center">
        <div
          className={cn(
            "mb-4 flex h-14 w-14 items-center justify-center rounded-2xl",
            isWebMode
              ? "bg-gradient-to-br from-sky-500/20 to-blue-600/20 text-sky-600 dark:text-sky-400"
              : isHybridMode
                ? "bg-gradient-to-br from-emerald-500/20 to-indigo-600/20 text-emerald-600 dark:text-emerald-400"
                : "bg-gradient-to-br from-indigo-600/20 to-violet-600/20 text-indigo-600 dark:text-indigo-400",
          )}
        >
          {isWebMode ? <Globe className="h-7 w-7" /> : <Bot className="h-7 w-7" />}
        </div>
        <h2 className="text-xl font-semibold tracking-tight">
          {isWebMode
            ? "Search the live web with citations"
            : isHybridMode
              ? "Search your documents & the live web"
              : "Ask anything about your documents"}
        </h2>
        <p className="mt-2 max-w-md text-sm text-muted-foreground">
          {isWebMode
            ? webSearchAvailable
              ? "Powered by Tavily AI Search. Answers cite live web sources inline with clickable domain badges."
              : "Tavily web search requires TAVILY_API_KEY on the backend. Switch to Docs mode or add your API key."
            : isHybridMode
              ? "Combines private passages from your uploaded files with live Tavily web results, clearly distinguishing internal vs. web citations."
              : "Responses are strictly grounded in documents uploaded to your private account, with always-visible document badges and page-level source citations."}
        </p>

        <div className="mt-6 grid w-full max-w-2xl gap-2.5 sm:grid-cols-3">
          {suggestions.map((prompt) => (
            <button
              key={prompt}
              type="button"
              onClick={() => onSuggestionClick(prompt)}
              className="rounded-xl border border-border/70 bg-card/80 p-3 text-left text-xs leading-relaxed text-muted-foreground transition-all hover:border-indigo-500/40 hover:bg-accent/50 hover:text-foreground"
            >
              {prompt}
            </button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5 p-4 sm:p-6">
      {messages.map((msg, idx) => {
        const isUser = msg.role === "user";
        const uniqueSourceDocIds = Array.from(
          new Set((msg.sources ?? []).map((src) => src.document_id).filter(Boolean)),
        );
        const feedbackDocumentId =
          uniqueSourceDocIds.length === 1 ? uniqueSourceDocIds[0] : undefined;
        const voteKey = msg.id ? String(msg.id) : `${conversationId ?? "new"}-${idx}`;
        const currentVote = localVotes[voteKey] ?? msg.feedback_rating ?? null;
        const isDownvoteOpen = downvoteKey === voteKey;

        return (
          <div
            key={msg.id ?? `${msg.role}-${idx}`}
            className={cn("flex gap-3", isUser ? "justify-end" : "justify-start")}
          >
            {!isUser && (
              <div className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-600 to-violet-600 text-white shadow-sm">
                <Bot className="h-4 w-4" />
              </div>
            )}

            <div
              className={cn(
                "max-w-3xl min-w-0 rounded-2xl px-4 py-3 text-sm shadow-sm",
                isUser
                  ? "bg-gradient-to-r from-indigo-600 to-violet-600 text-white"
                  : "border border-border/70 bg-card text-card-foreground",
              )}
            >
              {isUser ? (
                <p className="whitespace-pre-wrap leading-relaxed">{msg.content}</p>
              ) : (
                <AssistantMessageBody
                  msg={msg}
                  precedingQuestion={
                    idx > 0 && messages[idx - 1]?.role === "user"
                      ? messages[idx - 1].content
                      : undefined
                  }
                  onSearchWebFallback={onSearchWebFallback}
                />
              )}

              {!isUser && !msg.isStreaming && (
                <>
                  <div className="mt-2.5 flex items-center justify-between gap-4 border-t border-border/50 pt-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <span className="text-[11px] text-muted-foreground">
                        {getFooterLabel(msg)}
                      </span>
                      {msg.agent && AGENT_LABELS[msg.agent] && (
                        <Badge
                          variant="outline"
                          className="h-5 px-1.5 text-[10px] font-medium text-muted-foreground"
                        >
                          {AGENT_LABELS[msg.agent]}
                        </Badge>
                      )}
                    </div>
                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        aria-label="Copy answer"
                        onClick={() => void handleCopyAnswer(voteKey, msg.content)}
                      >
                        {copiedKey === voteKey ? (
                          <Check className="h-3.5 w-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                      </Button>
                      {msg.status !== "guardrail_blocked" &&
                        msg.status !== "pending_approval" &&
                        msg.status !== "approval_rejected" && (
                        <>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className={cn(
                              "h-7 w-7",
                              currentVote === 1 && "bg-emerald-500/15 text-emerald-600",
                            )}
                            disabled={feedbackMutation.isPending}
                            aria-label="Helpful answer"
                            onClick={() => {
                              setDownvoteKey(null);
                              downvoteForm.reset({ note: "" });
                              feedbackMutation.mutate({
                                voteKey,
                                rating: 1,
                                message_id: msg.id,
                                conversation_id: conversationId ?? undefined,
                                document_id: feedbackDocumentId,
                                note: "Helpful chat answer",
                              });
                            }}
                          >
                            <ThumbsUp className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className={cn(
                              "h-7 w-7",
                              (currentVote === -1 || isDownvoteOpen) &&
                                "bg-destructive/15 text-destructive",
                            )}
                            disabled={feedbackMutation.isPending}
                            aria-label="Unhelpful answer"
                            onClick={() => {
                              if (isDownvoteOpen) {
                                setDownvoteKey(null);
                                downvoteForm.reset({ note: "" });
                              } else {
                                setDownvoteKey(voteKey);
                                downvoteForm.reset({
                                  note:
                                    msg.feedback_rating === -1 && msg.feedback_note
                                      ? msg.feedback_note
                                      : "",
                                });
                              }
                            }}
                          >
                            <ThumbsDown className="h-3.5 w-3.5" />
                          </Button>
                        </>
                      )}
                    </div>
                  </div>

                  {isDownvoteOpen && (
                    <Form {...downvoteForm}>
                      <form
                        onSubmit={downvoteForm.handleSubmit((values) => {
                          feedbackMutation.mutate({
                            voteKey,
                            rating: -1,
                            message_id: msg.id,
                            conversation_id: conversationId ?? undefined,
                            document_id: feedbackDocumentId,
                            note: values.note.trim() || "Unhelpful chat answer",
                          });
                        })}
                        className="mt-2.5 space-y-2.5 rounded-xl border border-border/70 bg-muted/40 p-3"
                      >
                        <p className="text-xs font-medium text-foreground">
                          What went wrong with this answer?
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {FEEDBACK_QUICK_REASONS.map((reason) => (
                            <button
                              key={reason}
                              type="button"
                              onClick={() =>
                                downvoteForm.setValue("note", reason, {
                                  shouldValidate: true,
                                })
                              }
                              className={cn(
                                "rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors",
                                downvoteNoteValue === reason
                                  ? "border-indigo-500 bg-indigo-500/15 text-indigo-700 dark:text-indigo-300"
                                  : "border-border bg-background text-muted-foreground hover:text-foreground",
                              )}
                            >
                              {reason}
                            </button>
                          ))}
                        </div>
                        <FormField
                          control={downvoteForm.control}
                          name="note"
                          render={({ field }) => (
                            <FormItem>
                              <FormControl>
                                <Input
                                  placeholder="Optional detail (max 500 chars)..."
                                  maxLength={500}
                                  className="h-8 bg-background text-xs"
                                  {...field}
                                />
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                        <div className="flex justify-end gap-2">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-7 cursor-pointer text-xs"
                            disabled={feedbackMutation.isPending}
                            onClick={() => {
                              setDownvoteKey(null);
                              downvoteForm.reset({ note: "" });
                            }}
                          >
                            Cancel
                          </Button>
                          <Button
                            type="submit"
                            variant="gradient"
                            size="sm"
                            className="h-7 cursor-pointer text-xs"
                            disabled={feedbackMutation.isPending}
                          >
                            {feedbackMutation.isPending ? "Saving..." : "Submit"}
                          </Button>
                        </div>
                      </form>
                    </Form>
                  )}
                </>
              )}
            </div>

            {isUser && (
              <div className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                <User className="h-4 w-4" />
              </div>
            )}
          </div>
        );
      })}

      {isSending && !messages[messages.length - 1]?.isStreaming && (
        <div className="flex gap-3">
          <div className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-600 to-violet-600 text-white">
            <Bot className="h-4 w-4 animate-pulse" />
          </div>
          <div className="flex items-center gap-3 rounded-2xl border border-border/70 bg-card px-4 py-3">
            <div className="flex items-center gap-1.5">
              <span className="h-2 w-2 animate-bounce rounded-full bg-indigo-500 [animation-delay:-0.3s]" />
              <span className="h-2 w-2 animate-bounce rounded-full bg-indigo-500 [animation-delay:-0.15s]" />
              <span className="h-2 w-2 animate-bounce rounded-full bg-indigo-500" />
            </div>
            <span className="text-xs text-muted-foreground">
              Searching your documents &amp; generating answer...
            </span>
          </div>
        </div>
      )}
    </div>
  );
};

export default MessageList;
