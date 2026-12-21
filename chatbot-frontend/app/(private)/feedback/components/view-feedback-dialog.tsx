"use client";

import { FileText, MessageSquare, X } from "lucide-react";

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
import { FEEDBACK_RATING_META } from "@data";
import { formatDateTime } from "@lib/utils";

type ViewFeedbackDialogProps = {
  feedback: FeedbackItem | null;
  open: boolean;
  setOpen: (open: boolean) => void;
};

const ViewFeedbackDialog = ({
  feedback,
  open,
  setOpen,
}: ViewFeedbackDialogProps) => {
  const ratingKey: 1 | 0 | -1 =
    feedback?.rating === 1 ? 1 : feedback?.rating === -1 ? -1 : 0;
  const ratingMeta = FEEDBACK_RATING_META[ratingKey];

  return (
    <Dialog open={open} onOpenChange={setOpen} aria-hidden={!open}>
      <DialogContent
        onOpenAutoFocus={(e) => e.preventDefault()}
        aria-label="View Feedback Dialog"
      >
        <DialogHeader>
          <DialogTitle>Feedback details</DialogTitle>
          <DialogDescription>
            Submitted rating, linked context, and answer preview.
          </DialogDescription>
        </DialogHeader>

        {feedback && (
          <ScrollArea className="max-h-96 w-full">
            <div className="space-y-3 p-1 text-sm">
              <div className="space-y-3 rounded-xl border border-border/70 bg-muted/30 p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-muted-foreground">Rating</span>
                  <Badge variant={ratingMeta.tone}>{ratingMeta.scoreLabel}</Badge>
                </div>

                {(feedback.document_title || feedback.conversation_title) && (
                  <div className="space-y-1.5 border-t border-border/50 pt-2.5 text-xs">
                    {feedback.document_title && (
                      <div className="flex items-center gap-1.5 font-medium text-indigo-700 dark:text-indigo-300">
                        <FileText className="h-3.5 w-3.5 shrink-0" />
                        <span>Document: {feedback.document_title}</span>
                      </div>
                    )}
                    {feedback.conversation_title && (
                      <div className="flex items-center gap-1.5 text-muted-foreground">
                        <MessageSquare className="h-3.5 w-3.5 shrink-0" />
                        <span>Conversation: {feedback.conversation_title}</span>
                      </div>
                    )}
                  </div>
                )}

                {feedback.message_excerpt && (
                  <div className="border-t border-border/50 pt-2.5">
                    <p className="text-xs text-muted-foreground">Rated AI Answer</p>
                    <p className="mt-1 rounded-md border border-border/60 bg-background/70 p-2.5 text-xs leading-relaxed text-muted-foreground">
                      &ldquo;{feedback.message_excerpt}&rdquo;
                    </p>
                  </div>
                )}

                <div className="border-t border-border/50 pt-2.5">
                  <p className="text-xs text-muted-foreground">Note</p>
                  <p className="mt-1 whitespace-pre-wrap">
                    {feedback.note || "No note provided."}
                  </p>
                </div>

                <div className="text-xs text-muted-foreground">
                  Submitted: {formatDateTime(feedback.created_at)}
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

export default ViewFeedbackDialog;
