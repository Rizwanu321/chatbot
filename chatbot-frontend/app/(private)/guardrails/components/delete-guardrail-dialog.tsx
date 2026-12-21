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

type DeleteGuardrailDialogProps = {
  event: GuardrailAuditItem | null;
  open: boolean;
  setOpen: (open: boolean) => void;
};

const DeleteGuardrailDialog = ({
  event,
  open,
  setOpen,
}: DeleteGuardrailDialogProps) => {
  const queryClient = useQueryClient();
  const toastIdRef = useRef<string | number | undefined>(undefined);

  const { mutate, isPending } = useMutation({
    mutationFn: async () => {
      toastIdRef.current = toast.loading("Deleting guardrail event...", {
        description: "Please wait...",
      });
      return axios.delete(`/api/admin/guardrails/events/${event?.id}`);
    },
    onSuccess: () => {
      toast.success("Success!", {
        id: toastIdRef.current,
        description: "Guardrail event deleted.",
      });
      queryClient.invalidateQueries({ queryKey: ["guardrail-events"] });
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
        aria-label="Delete Guardrail Event Dialog"
      >
        <DialogHeader>
          <DialogTitle>Delete guardrail event</DialogTitle>
          <DialogDescription>
            This removes the selected audit log record permanently. Continue?
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => setOpen(false)}
            disabled={isPending}
            className="cursor-pointer"
          >
            <X className="h-4 w-4" />
            Cancel
          </Button>
          <Button
            type="button"
            variant="gradient"
            onClick={() => mutate()}
            disabled={isPending || !event}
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

export default DeleteGuardrailDialog;
