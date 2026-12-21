"use client";

import { useRef } from "react";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2, Trash2, X } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@components/ui/dialog";
import { getApiErrorMessage } from "@lib/api-error";
import axios from "@config/axios";

type DeleteApprovalDialogProps = {
  approval: ApprovalItem | null;
  isAdmin: boolean;
  open: boolean;
  setOpen: (open: boolean) => void;
};

const DeleteApprovalDialog = ({
  approval,
  isAdmin,
  open,
  setOpen,
}: DeleteApprovalDialogProps) => {
  const queryClient = useQueryClient();
  const toastIdRef = useRef<string | number | undefined>(undefined);
  const isCancel = Boolean(approval && approval.status === "pending" && !isAdmin);

  const { mutate, isPending } = useMutation({
    mutationFn: async (id: string) => {
      toastIdRef.current = toast.loading(
        isCancel ? "Cancelling request..." : "Deleting record...",
        { description: "Please wait..." },
      );
      return axios.delete(`/api/approvals/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["approvals"] });
      queryClient.invalidateQueries({ queryKey: ["approvals-pending-count"] });
      if (approval?.conversation_id) {
        queryClient.invalidateQueries({
          queryKey: ["conversation-messages", approval.conversation_id],
        });
      }
      queryClient.invalidateQueries({ queryKey: ["conversations"] });
      toast.success("Success!", {
        id: toastIdRef.current,
        description: isCancel
          ? "Approval request cancelled."
          : "Approval record deleted.",
      });
      setOpen(false);
    },
    onError: (error: unknown) => {
      toast.error("Error!", {
        id: toastIdRef.current,
        description: getApiErrorMessage(error),
      });
    },
  });

  return (
    <Dialog open={open} onOpenChange={setOpen} aria-hidden={!open}>
      <DialogContent
        onOpenAutoFocus={(e) => e.preventDefault()}
        aria-label="Delete Approval Dialog"
      >
        <DialogHeader>
          <DialogTitle>
            {isCancel ? "Cancel approval request" : "Delete approval record"}
          </DialogTitle>
          <DialogDescription>
            {isCancel
              ? "Are you sure you want to cancel this pending approval request? The linked chat message will be marked as cancelled."
              : "Are you sure you want to permanently remove this approval record?"}
          </DialogDescription>
        </DialogHeader>

        {approval && (
          <div className="rounded-xl border border-border/70 bg-muted/30 p-3 text-xs">
            <p className="text-muted-foreground">Submitted prompt</p>
            <p className="mt-1 line-clamp-3 font-medium text-foreground">
              {approval.question}
            </p>
          </div>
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
            variant="gradient"
            disabled={isPending || !approval}
            onClick={() => approval && mutate(approval.id)}
            className="cursor-pointer"
          >
            {isPending ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                {isCancel ? "Cancelling..." : "Deleting..."}
              </>
            ) : (
              <>
                <Trash2 className="h-4 w-4" />
                {isCancel ? "Cancel Request" : "Delete"}
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default DeleteApprovalDialog;
