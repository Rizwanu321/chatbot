"use client";

import { useEffect, useRef } from "react";

import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, Send, Square } from "lucide-react";
import { useForm } from "react-hook-form";

import { Button } from "@components/ui/button";
import { Form, FormControl, FormField, FormItem, FormMessage } from "@components/ui/form";
import { Textarea } from "@components/ui/textarea";
import { type CreateMessageInput, CreateMessageSchema } from "@schemas/chat";

type ChatComposerProps = {
  isSending: boolean;
  prefillQuestion: string | null;
  onPrefillConsumed: () => void;
  onSend: (question: string) => void;
  onStop?: () => void;
};

const ChatComposer = ({
  isSending,
  prefillQuestion,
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
                        placeholder="Ask anything about your uploaded documents..."
                        className="min-h-[56px] max-h-40 resize-none border-0 bg-transparent pr-14 shadow-none focus-visible:ring-0"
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

                    {isSending && onStop ? (
                      <Button
                        type="button"
                        variant="destructive"
                        size="icon"
                        className="absolute bottom-2.5 right-2.5 h-9 w-9 rounded-xl"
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
                        className="absolute bottom-2.5 right-2.5 h-9 w-9 rounded-xl"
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
                  <FormMessage />
                </FormItem>
              )}
            />

            <div className="flex items-center justify-between px-1 text-[11px] text-muted-foreground">
              <span>Enter to send &middot; Shift+Enter for new line</span>
              {questionValue.length > 1500 && (
                <span className="font-mono">{questionValue.length}/2000</span>
              )}
            </div>
          </form>
        </Form>
      </div>
    </div>
  );
};

export default ChatComposer;
