"use client";

import { useEffect, useRef, useState } from "react";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, Loader2, Mail, X } from "lucide-react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";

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
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@components/ui/form";
import { ScrollArea } from "@components/ui/scroll-area";
import { Textarea } from "@components/ui/textarea";
import {
  type DecisionApprovalInput,
  DecisionApprovalSchema,
  type UpdateApprovalInput,
} from "@schemas/approvals";
import { APPROVAL_TRIGGER_META } from "@data";
import { getApiErrorMessage } from "@lib/api-error";
import axios from "@config/axios";

type UpdateApprovalDialogProps = {
  approval: ApprovalItem | null;
  open: boolean;
  setOpen: (open: boolean) => void;
};

const UpdateApprovalDialog = ({
  approval,
  open,
  setOpen,
}: UpdateApprovalDialogProps) => {
  const queryClient = useQueryClient();
  const toastIdRef = useRef<string | number | undefined>(undefined);
  const [pendingAction, setPendingAction] = useState<"approve" | "reject" | null>(null);

  const form = useForm<DecisionApprovalInput>({
    resolver: zodResolver(DecisionApprovalSchema),
    mode: "onTouched",
    defaultValues: { note: "" },
  });

  const watchedNote = form.watch("note") ?? "";

  useEffect(() => {
    if (open) {
      form.reset({ note: "" });
      setPendingAction(null);
    }
  }, [open, approval?.id, form]);

  const { mutate, isPending } = useMutation({
    mutationFn: async (payload: UpdateApprovalInput) => {
      toastIdRef.current = toast.loading(
        payload.approve ? "Approving request..." : "Rejecting request...",
        { description: "Please wait..." },
      );
      const { data } = await axios.post<ApprovalDecisionResponse>(
        `/api/approvals/${approval?.id}/decision`,
        payload,
      );
      return data;
    },
    onMutate: (variables) => {
      setPendingAction(variables.approve ? "approve" : "reject");
    },
    onSuccess: (data, variables) => {
      queryClient.invalidateQueries({ queryKey: ["approvals"] });
      queryClient.invalidateQueries({ queryKey: ["approvals-pending-count"] });
      if (approval?.conversation_id) {
        queryClient.invalidateQueries({
          queryKey: ["conversation-messages", approval.conversation_id],
        });
      }
      queryClient.invalidateQueries({ queryKey: ["conversations"] });

      if (variables.approve) {
        if (data.action_payload?.type === "send_email") {
          if (data.executed) {
            toast.success("Success!", {
              id: toastIdRef.current,
              description:
                data.action_payload.delivery_status === "simulated"
                  ? "Approved and email simulated (console mode)."
                  : "Approved and email sent.",
            });
          } else {
            toast.warning("Warning", {
              id: toastIdRef.current,
              description: `Request approved, but email delivery failed: ${data.execution_error ?? "Unknown error"}`,
            });
          }
        } else if (data.executed) {
          toast.success("Success!", {
            id: toastIdRef.current,
            description: "Request approved and answer generated in chat.",
          });
        } else if (data.execution_error) {
          toast.warning("Warning", {
            id: toastIdRef.current,
            description: `Request approved, but answer generation failed: ${data.execution_error}`,
          });
        } else {
          toast.success("Success!", {
            id: toastIdRef.current,
            description: "Request approved.",
          });
        }
      } else {
        toast.success("Success!", {
          id: toastIdRef.current,
          description: "Request rejected.",
        });
      }
      form.reset();
      setOpen(false);
    },
    onError: (error: unknown) => {
      toast.error("Error!", {
        id: toastIdRef.current,
        description: getApiErrorMessage(error),
      });
    },
    onSettled: () => {
      setPendingAction(null);
    },
  });

  const handleDecision = (approve: boolean) => {
    void form.handleSubmit((values) => {
      mutate({ approve, note: values.note?.trim() ?? "" });
    })();
  };

  const triggerMeta = approval?.trigger_reason
    ? APPROVAL_TRIGGER_META[approval.trigger_reason]
    : undefined;
  const requesterLabel =
    approval?.requester_name || approval?.requester_email || approval?.requester;
  const emailPayload =
    approval?.action_payload?.type === "send_email" ? approval.action_payload : null;

  return (
    <Dialog open={open} onOpenChange={setOpen} aria-hidden={!open}>
      <DialogContent
        onOpenAutoFocus={(e) => e.preventDefault()}
        aria-label="Review Approval Request Dialog"
        className="max-w-xl"
      >
        <DialogHeader>
          <DialogTitle>Review approval request</DialogTitle>
          <DialogDescription>
            {emailPayload
              ? "Review the drafted email below. Approving will deliver this email to the recipient and post confirmation in the requester's chat."
              : "Approving will safely execute the read-only RAG lookup on the requester's authorized documents and update their chat thread. Decisions are recorded in the audit log."}
          </DialogDescription>
        </DialogHeader>

        {approval && (
          <Form {...form}>
            <form
              id="update-approval-form"
              onSubmit={form.handleSubmit((values) =>
                mutate({ approve: true, note: values.note?.trim() ?? "" }),
              )}
              className="w-full"
            >
              <ScrollArea className="max-h-96 w-full">
                <div className="space-y-4 p-1">
                  <div className="space-y-2.5 rounded-xl border border-border/70 bg-muted/30 p-4 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="text-muted-foreground">
                        Requester:{" "}
                        <span className="font-medium text-foreground">{requesterLabel}</span>
                      </span>
                      <Badge variant="outline" className="text-[11px]">
                        {triggerMeta?.label ?? approval.trigger_reason ?? "Sensitive Action"}
                      </Badge>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">Submitted prompt</p>
                      <p className="mt-1 whitespace-pre-wrap font-medium">{approval.question}</p>
                    </div>
                  </div>

                  {emailPayload && (
                    <div className="space-y-2 rounded-xl border border-indigo-500/30 bg-indigo-500/5 p-4 text-xs">
                      <div className="flex items-center gap-1.5 font-semibold text-indigo-700 dark:text-indigo-300">
                        <Mail className="h-3.5 w-3.5" />
                        <span>Email Draft Preview</span>
                      </div>
                      <div className="space-y-1">
                        <p>
                          <span className="text-muted-foreground">To: </span>
                          <span className="font-mono font-medium text-foreground">
                            {emailPayload.to}
                          </span>
                        </p>
                        {emailPayload.document_title && (
                          <p>
                            <span className="text-muted-foreground">Document: </span>
                            <span className="font-medium text-foreground">
                              {emailPayload.document_title}
                            </span>
                          </p>
                        )}
                        <p>
                          <span className="text-muted-foreground">Subject: </span>
                          <span className="font-medium text-foreground">
                            {emailPayload.subject}
                          </span>
                        </p>
                      </div>
                      <div className="max-h-40 overflow-y-auto whitespace-pre-wrap rounded-lg border border-border/60 bg-background/80 p-2.5 leading-relaxed text-foreground">
                        {emailPayload.body}
                      </div>
                    </div>
                  )}

                  <FormField
                    control={form.control}
                    name="note"
                    render={({ field }) => (
                      <FormItem>
                        <div className="flex items-center justify-between">
                          <FormLabel className="text-xs">Decision note (optional)</FormLabel>
                          <span className="text-[11px] text-muted-foreground">
                            {watchedNote.length}/500
                          </span>
                        </div>
                        <FormControl>
                          <Textarea
                            maxLength={500}
                            rows={3}
                            disabled={isPending}
                            placeholder="Add context or reason for your decision..."
                            {...field}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              </ScrollArea>
            </form>
          </Form>
        )}

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={isPending}
            onClick={() => setOpen(false)}
            className="cursor-pointer"
          >
            <X className="h-4 w-4" />
            Cancel
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={isPending || !approval}
            onClick={() => handleDecision(false)}
            className="cursor-pointer"
          >
            {pendingAction === "reject" ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <X className="h-4 w-4" />
            )}
            {pendingAction === "reject" ? "Rejecting..." : "Reject"}
          </Button>
          <Button
            type="submit"
            variant="gradient"
            form="update-approval-form"
            disabled={isPending || !approval}
            className="cursor-pointer"
          >
            {pendingAction === "approve" ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Check className="h-4 w-4" />
            )}
            {pendingAction === "approve"
              ? emailPayload
                ? "Sending..."
                : "Approving..."
              : emailPayload
                ? "Approve & Send Email"
                : "Approve & Answer"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default UpdateApprovalDialog;
