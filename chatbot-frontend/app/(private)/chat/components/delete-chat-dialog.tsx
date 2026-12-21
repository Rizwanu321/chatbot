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

type DeleteChatDialogProps = {
  conversation: ConversationItem | null;
  open: boolean;
  setOpen: (open: boolean) => void;
  onDeleted: (deletedId: string) => void;
};

const DeleteChatDialog = ({
  conversation,
  open,
  setOpen,
  onDeleted,
}: DeleteChatDialogProps) => {
  const queryClient = useQueryClient();
  const toastIdRef = useRef<string | number | undefined>(undefined);

  const { mutate, isPending } = useMutation({
    mutationFn: async (id: string) => {
      toastIdRef.current = toast.loading("Deleting conversation...", {
        description: "Please wait...",
      });
      return axios.delete(`/api/conversations/${id}`);
    },
    onSuccess: () => {
      if (conversation) {
        onDeleted(conversation.id);
      }
      toast.success("Success!", {
        id: toastIdRef.current,
        description: "Conversation deleted.",
      });
      queryClient.invalidateQueries({ queryKey: ["conversations"] });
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
        aria-label="Delete Conversation Dialog"
      >
        <DialogHeader>
          <DialogTitle>Delete conversation</DialogTitle>
          <DialogDescription>
            Are you sure you want to delete &ldquo;{conversation?.title}&rdquo;? All messages
            in this thread will be permanently removed.
          </DialogDescription>
        </DialogHeader>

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
            disabled={isPending || !conversation}
            onClick={() => conversation && mutate(conversation.id)}
            className="cursor-pointer"
          >
            {isPending ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Deleting...
              </>
            ) : (
              <>
                <Trash2 className="h-4 w-4" />
                Delete
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default DeleteChatDialog;
