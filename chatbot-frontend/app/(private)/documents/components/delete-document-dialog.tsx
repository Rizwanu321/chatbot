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

type DeleteDocumentDialogProps = {
  document: DocumentItem | null;
  open: boolean;
  setOpen: (open: boolean) => void;
};

const DeleteDocumentDialog = ({
  document,
  open,
  setOpen,
}: DeleteDocumentDialogProps) => {
  const queryClient = useQueryClient();
  const toastIdRef = useRef<string | number | undefined>(undefined);

  const { mutate, isPending } = useMutation({
    mutationFn: async () => {
      toastIdRef.current = toast.loading("Deleting document...", {
        description: "Please wait...",
      });
      return axios.delete(`/api/documents/${document?.id}`);
    },
    onSuccess: () => {
      toast.success("Success!", {
        id: toastIdRef.current,
        description: "Document deleted.",
      });
      queryClient.invalidateQueries({ queryKey: ["documents"] });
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
        aria-label="Delete Document Dialog"
      >
        <DialogHeader>
          <DialogTitle>Delete document</DialogTitle>
          <DialogDescription>
            Are you sure you want to delete &ldquo;{document?.title}&rdquo;? Its vector
            chunks and S3 file will be permanently removed.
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
            disabled={isPending || !document}
            onClick={() => mutate()}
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

export default DeleteDocumentDialog;
