"use client";

import { useEffect, useRef } from "react";

import { zodResolver } from "@hookform/resolvers/zod";
import { FileText, Globe, Layers, Loader2, Send, Square } from "lucide-react";
import { useForm } from "react-hook-form";

import { Button } from "@components/ui/button";
import { Form, FormControl, FormField, FormItem, FormMessage } from "@components/ui/form";
import { Textarea } from "@components/ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@components/ui/tooltip";
import { type CreateMessageInput, CreateMessageSchema } from "@schemas/chat";
import { CHAT_SEARCH_MODES } from "@data";
import { cn } from "@lib/utils";

type ChatComposerProps = {
  isSending: boolean;
  searchMode: SearchMode;
  webSearchAvailable: boolean;
  selectedDocumentTitle?: string | null;
  prefillQuestion: string | null;
  onSearchModeChange: (mode: SearchMode) => void;
  onPrefillConsumed: () => void;
  onSend: (question: string) => void;
  onStop?: () => void;
};

const MODE_ICONS = {
  docs: FileText,
  web: Globe,
  hybrid: Layers,
} as const;

const ChatComposer = ({
  isSending,
  searchMode,
  webSearchAvailable,
  selectedDocumentTitle,
  prefillQuestion,
  onSearchModeChange,
  onPrefillConsumed,
  onSend,
  onStop,
}: ChatComposerProps) => {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const form = useForm<CreateMessageInput>({
    resolver: zodResolver(CreateMessageSchema),
    defaultValues: { question: "" },
  });

  const questionValue = form.watch("question") ?? "";
  const isEmpty = !questionValue.trim();

  useEffect(() => {
    if (prefillQuestion) {
      form.setValue("question", prefillQuestion, { shouldValidate: true });
      textareaRef.current?.focus();
      onPrefillConsumed();
    }
  }, [prefillQuestion, form, onPrefillConsumed]);

  const activeModeMeta =
    CHAT_SEARCH_MODES.find((mode) => mode.value === searchMode) ?? CHAT_SEARCH_MODES[0];

  const placeholder =
    selectedDocumentTitle && searchMode !== "web"
      ? searchMode === "hybrid"
        ? `Ask about "${selectedDocumentTitle}" or search the live web...`
        : `Ask anything about "${selectedDocumentTitle}"...`
      : activeModeMeta.placeholder;

  const submitForm = (values: CreateMessageInput) => {
    onSend(values.question);
    form.reset();
  };

  return (
    <div className="border-t border-border/60 bg-card/50 px-3 py-3 sm:px-6 sm:py-4">
      <div className="mx-auto max-w-3xl">
        <Form {...form}>
          <form onSubmit={form.handleSubmit(submitForm)} className="space-y-1.5">
            <FormField
              control={form.control}
              name="question"
              render={({ field }) => (
                <FormItem>
                  <div className="relative rounded-2xl border border-border/80 bg-background shadow-sm transition-all focus-within:border-indigo-500/60 focus-within:ring-2 focus-within:ring-indigo-500/20">
                    <FormControl>
                      <Textarea
                        placeholder={placeholder}
                        className="min-h-[52px] max-h-40 resize-none border-0 bg-transparent px-4 pb-1 pt-3 shadow-none focus-visible:ring-0"
                        rows={2}
                        disabled={isSending}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && !e.shiftKey) {
                            e.preventDefault();
                            if (isEmpty || isSending) return;
                            void form.handleSubmit(submitForm)();
                          }
                        }}
                        {...field}
                        ref={(el) => {
                          field.ref(el);
                          textareaRef.current = el;
                        }}
                      />
                    </FormControl>

                    <div className="flex items-center justify-between gap-2 px-2.5 pb-2.5 pt-1">
                      <div
                        role="radiogroup"
                        aria-label="Search scope"
                        className="inline-flex items-center rounded-xl border border-border/70 bg-muted/50 p-0.5"
                      >
                        {CHAT_SEARCH_MODES.map((mode) => {
                          const Icon = MODE_ICONS[mode.value];
                          const isActive = searchMode === mode.value;
                          const needsConfig = mode.value !== "docs" && !webSearchAvailable;

                          return (
                            <Tooltip key={mode.value}>
                              <TooltipTrigger asChild>
                                <button
                                  type="button"
                                  role="radio"
                                  aria-checked={isActive}
                                  disabled={isSending}
                                  onClick={() => onSearchModeChange(mode.value)}
                                  className={cn(
                                    "inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition-all disabled:cursor-not-allowed disabled:opacity-60",
                                    isActive
                                      ? mode.value === "web"
                                        ? "bg-sky-600 text-white shadow-sm"
                                        : mode.value === "hybrid"
                                          ? "bg-emerald-600 text-white shadow-sm"
                                          : "bg-indigo-600 text-white shadow-sm"
                                      : "text-muted-foreground hover:bg-background/70 hover:text-foreground",
                                  )}
                                >
                                  <Icon className="h-3.5 w-3.5 shrink-0" />
                                  <span>{mode.label}</span>
                                  {needsConfig && (
                                    <span
                                      aria-hidden="true"
                                      className={cn(
                                        "h-1.5 w-1.5 rounded-full",
                                        isActive ? "bg-amber-200" : "bg-amber-500",
                                      )}
                                    />
                                  )}
                                </button>
                              </TooltipTrigger>
                              <TooltipContent side="top" className="max-w-xs text-xs">
                                <p className="font-medium">{mode.description}</p>
                                {needsConfig && (
                                  <p className="mt-1 text-[11px] text-amber-600 dark:text-amber-400">
                                    Add TAVILY_API_KEY on backend to activate live web results.
                                  </p>
                                )}
                              </TooltipContent>
                            </Tooltip>
                          );
                        })}
                      </div>

                      <div className="flex items-center gap-2">
                        {questionValue.length > 1500 && (
                          <span className="font-mono text-[11px] text-muted-foreground">
                            {questionValue.length}/2000
                          </span>
                        )}

                        {isSending && onStop ? (
                          <Button
                            type="button"
                            variant="destructive"
                            size="icon"
                            className="h-9 w-9 shrink-0 rounded-xl"
                            onClick={onStop}
                            aria-label="Stop generating"
                          >
                            <Square className="h-3.5 w-3.5 fill-current" />
                          </Button>
                        ) : (
                          <Button
                            type="submit"
                            variant="gradient"
                            size="icon"
                            className="h-9 w-9 shrink-0 rounded-xl"
                            disabled={isSending || isEmpty}
                            aria-label="Send message"
                          >
                            {isSending ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <Send className="h-4 w-4" />
                            )}
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>
                  <FormMessage />
                </FormItem>
              )}
            />

            <div className="flex items-center justify-between px-1 text-[11px] text-muted-foreground">
              <span>Enter to send &middot; Shift+Enter for new line</span>
              {searchMode !== "docs" && !webSearchAvailable && (
                <span className="text-amber-600 dark:text-amber-400">
                  Tavily API key not configured
                </span>
              )}
            </div>
          </form>
        </Form>
      </div>
    </div>
  );
};

export default ChatComposer;
