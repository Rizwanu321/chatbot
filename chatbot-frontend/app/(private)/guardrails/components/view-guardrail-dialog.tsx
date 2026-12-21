"use client";

import { useState } from "react";

import { Check, Copy, ShieldBan, ShieldCheck, User, X } from "lucide-react";

import { Badge } from "@components/ui/badge";
import { Button } from "@components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@components/ui/dialog";
import { ScrollArea } from "@components/ui/scroll-area";
import { GUARDRAIL_REASON_META } from "@data";
import { formatDateTime } from "@lib/utils";

type ViewGuardrailDialogProps = {
  event: GuardrailAuditItem | null;
  open: boolean;
  setOpen: (open: boolean) => void;
};

const ViewGuardrailDialog = ({
  event,
  open,
  setOpen,
}: ViewGuardrailDialogProps) => {
  const [copied, setCopied] = useState(false);

  const handleCopyPrompt = async () => {
    if (!event?.prompt) return;
    try {
      await navigator.clipboard.writeText(event.prompt);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard write unavailable in this context.
    }
  };

  const reasonMeta = event?.reason
    ? GUARDRAIL_REASON_META[event.reason]
    : undefined;
  const isInput = event?.action === "guardrail_input_blocked";

  return (
    <Dialog open={open} onOpenChange={setOpen} aria-hidden={!open}>
      <DialogContent
        onOpenAutoFocus={(e) => e.preventDefault()}
        aria-label="View Guardrail Event Dialog"
      >
        <DialogHeader>
          <DialogTitle>Guardrail Event Details</DialogTitle>
          <DialogDescription>
            Full blocked prompt payload, matched rule, and user identity.
          </DialogDescription>
        </DialogHeader>

        {event && (
          <ScrollArea className="max-h-96 w-full">
            <div className="space-y-3 p-1 text-sm">
              <div className="space-y-3 rounded-xl border border-border/70 bg-muted/30 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-muted-foreground">
                    Guardrail Type
                  </span>
                  {isInput ? (
                    <Badge variant="destructive">
                      <ShieldBan className="h-3 w-3" />
                      Input Blocked
                    </Badge>
                  ) : (
                    <Badge variant="secondary">
                      <ShieldCheck className="h-3 w-3" />
                      Output Blocked
                    </Badge>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/50 pt-2.5">
                  <span className="text-xs text-muted-foreground">
                    Matched Rule
                  </span>
                  <Badge variant={reasonMeta?.tone ?? "outline"}>
                    {reasonMeta?.label ?? (event.reason || "Unknown")}
                  </Badge>
                </div>

                {reasonMeta?.description && (
                  <p className="text-xs text-muted-foreground">
                    {reasonMeta.description}
                  </p>
                )}

                <div className="space-y-1 border-t border-border/50 pt-2.5 text-xs">
                  <div className="flex items-center gap-1.5 font-medium">
                    <User className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    <span>{event.user_name || event.actor}</span>
                  </div>
                  {event.user_email && (
                    <p className="pl-5 text-muted-foreground">{event.user_email}</p>
                  )}
                  <p className="pl-5 font-mono text-[11px] text-muted-foreground">
                    Actor ID: {event.actor}
                  </p>
                </div>

                <div className="border-t border-border/50 pt-2.5">
                  <div className="mb-1.5 flex items-center justify-between">
                    <span className="text-xs text-muted-foreground">
                      Blocked Prompt
                    </span>
                    {event.prompt && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-7 cursor-pointer gap-1 px-2 text-xs"
                        onClick={() => void handleCopyPrompt()}
                      >
                        {copied ? (
                          <>
                            <Check className="h-3 w-3 text-emerald-500" />
                            Copied
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" />
                            Copy
                          </>
                        )}
                      </Button>
                    )}
                  </div>
                  {event.prompt ? (
                    <pre className="whitespace-pre-wrap break-words rounded-lg border border-border/60 bg-background/80 p-3 font-mono text-xs leading-relaxed">
                      {event.prompt}
                    </pre>
                  ) : (
                    <p className="text-xs italic text-muted-foreground">
                      Prompt text was not captured for this legacy event.
                    </p>
                  )}
                </div>

                <div className="border-t border-border/50 pt-2.5 text-xs text-muted-foreground">
                  Logged at: {formatDateTime(event.created_at)}
                </div>
              </div>
            </div>
          </ScrollArea>
        )}

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => setOpen(false)}
            className="cursor-pointer"
          >
            <X className="h-4 w-4" />
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default ViewGuardrailDialog;
