"use client";

import { Loader2, Mail, RotateCcw, X } from "lucide-react";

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
import { APPROVAL_STATUS_META, APPROVAL_TRIGGER_META } from "@data";
import { formatDateTime } from "@lib/utils";

type ViewApprovalDialogProps = {
  approval: ApprovalItem | null;
  open: boolean;
  setOpen: (open: boolean) => void;
  canRetry?: boolean;
  isRetrying?: boolean;
  onRetry?: (item: ApprovalItem) => void;
};

const ViewApprovalDialog = ({
  approval,
  open,
  setOpen,
  canRetry,
  isRetrying,
  onRetry,
}: ViewApprovalDialogProps) => {
  const triggerMeta = approval?.trigger_reason
    ? APPROVAL_TRIGGER_META[approval.trigger_reason]
    : undefined;
  const statusMeta = approval ? APPROVAL_STATUS_META[approval.status] : undefined;
  const emailPayload =
    approval?.action_payload?.type === "send_email" ? approval.action_payload : null;

  return (
    <Dialog open={open} onOpenChange={setOpen} aria-hidden={!open}>
      <DialogContent
        onOpenAutoFocus={(e) => e.preventDefault()}
        aria-label="View Approval Dialog"
        className="max-w-xl"
      >
        <DialogHeader>
          <DialogTitle>Approval request details</DialogTitle>
          <DialogDescription>
            Human-in-the-loop governance record for sensitive chat prompts.
          </DialogDescription>
        </DialogHeader>

        {approval && (
          <ScrollArea className="max-h-96 w-full">
            <div className="space-y-4 p-1 text-sm">
              <div className="space-y-3 rounded-xl border border-border/70 bg-muted/30 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Badge variant="outline" className="text-[11px]">
                    {triggerMeta?.label ?? approval.trigger_reason ?? "Sensitive Action"}
                  </Badge>
                  <Badge
                    variant={
                      approval.status === "approved"
                        ? "success"
                        : approval.status === "pending"
                          ? "warning"
                          : "destructive"
                    }
                  >
                    {statusMeta?.label ?? approval.status}
                  </Badge>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Prompt</p>
                  <p className="mt-1 whitespace-pre-wrap font-medium">{approval.question}</p>
                </div>
                {approval.decision_note && (
                  <div>
                    <p className="text-xs text-muted-foreground">Decision Note</p>
                    <p className="mt-1 whitespace-pre-wrap text-foreground">
                      {approval.decision_note}
                    </p>
                  </div>
                )}
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <p className="text-muted-foreground">Requester</p>
                    <p className="font-medium">
                      {approval.requester_name ?? approval.requester_email ?? approval.requester}
                    </p>
                    {approval.requester_name && approval.requester_email && (
                      <p className="break-all text-[11px] text-muted-foreground">
                        {approval.requester_email}
                      </p>
                    )}
                  </div>
                  <div>
                    <p className="text-muted-foreground">Reviewer</p>
                    <p className="font-medium">
                      {approval.reviewer_name ?? approval.reviewer_email ?? approval.reviewer ?? "—"}
                    </p>
                    {approval.reviewer_name && approval.reviewer_email && (
                      <p className="break-all text-[11px] text-muted-foreground">
                        {approval.reviewer_email}
                      </p>
                    )}
                  </div>
                  <div>
                    <p className="text-muted-foreground">Requested At</p>
                    <p>{formatDateTime(approval.created_at)}</p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">Reviewed At</p>
                    <p>{formatDateTime(approval.reviewed_at)}</p>
                  </div>
                </div>
              </div>

              {emailPayload && (
                <div className="space-y-2.5 rounded-xl border border-indigo-500/30 bg-indigo-500/5 p-4 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 font-semibold text-indigo-700 dark:text-indigo-300">
                      <Mail className="h-3.5 w-3.5" />
                      Email Agent Details
                    </span>
                    <Badge
                      variant={
                        emailPayload.delivery_status === "sent"
                          ? "success"
                          : emailPayload.delivery_status === "failed"
                            ? "destructive"
                            : "secondary"
                      }
                    >
                      {emailPayload.delivery_status === "sent"
                        ? `Sent via ${(emailPayload.provider ?? "email").toUpperCase()}`
                        : emailPayload.delivery_status === "simulated"
                          ? "Simulated (Console)"
                          : emailPayload.delivery_status === "sending"
                            ? "Sending..."
                            : emailPayload.delivery_status === "failed"
                              ? "Delivery Failed"
                              : "Pending Approval"}
                    </Badge>
                  </div>
                  <div className="space-y-1">
                    <p>
                      <span className="text-muted-foreground">To: </span>
                      <span className="font-mono font-medium">{emailPayload.to}</span>
                    </p>
                    {emailPayload.document_title && (
                      <p>
                        <span className="text-muted-foreground">Source Document: </span>
                        <span className="font-medium">{emailPayload.document_title}</span>
                      </p>
                    )}
                    <p>
                      <span className="text-muted-foreground">Subject: </span>
                      <span className="font-medium">{emailPayload.subject}</span>
                    </p>
                    {emailPayload.error && (
                      <p className="text-destructive">Error: {emailPayload.error}</p>
                    )}
                  </div>
                  {emailPayload.body && (
                    <div className="max-h-40 overflow-y-auto whitespace-pre-wrap rounded-lg border border-border/60 bg-background/80 p-2.5 leading-relaxed text-foreground">
                      {emailPayload.body}
                    </div>
                  )}
                </div>
              )}

              {approval.status === "approved" && !emailPayload && (
                <div className="space-y-2 rounded-xl border border-border/70 bg-card p-4">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-muted-foreground">
                      Read-only RAG Execution
                    </span>
                    <Badge variant={approval.executed ? "success" : "secondary"}>
                      {approval.executed ? "Executed (read-only RAG)" : "Not executed"}
                    </Badge>
                  </div>
                  {approval.result_answer && (
                    <p className="whitespace-pre-wrap text-xs leading-relaxed text-foreground">
                      {approval.result_answer}
                    </p>
                  )}
                </div>
              )}
            </div>
          </ScrollArea>
        )}

        <DialogFooter>
          {canRetry && approval && onRetry && (
            <Button
              type="button"
              variant="gradient"
              disabled={isRetrying}
              onClick={() => onRetry(approval)}
              className="cursor-pointer"
            >
              {isRetrying ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <RotateCcw className="h-4 w-4" />
              )}
              {isRetrying ? "Retrying..." : "Retry Send"}
            </Button>
          )}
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

export default ViewApprovalDialog;
