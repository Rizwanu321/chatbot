"use client";

import { useRef } from "react";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2, LogOut, X } from "lucide-react";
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

type RevokeUserSessionsDialogProps = {
  user: AdminUserItem | null;
  open: boolean;
  setOpen: (open: boolean) => void;
};

const RevokeUserSessionsDialog = ({
  user,
  open,
  setOpen,
}: RevokeUserSessionsDialogProps) => {
  const queryClient = useQueryClient();
  const toastIdRef = useRef<string | number | undefined>(undefined);

  const revokeSessionsMutation = useMutation({
    mutationFn: async () => {
      if (!user) {
        throw new Error("No user selected.");
      }
      toastIdRef.current = toast.loading("Revoking sessions...", {
        description: "Please wait...",
      });
      const { data } = await axios.post<RevokeSessionsResponse>(
        `/api/admin/users/${user.id}/revoke-sessions`,
      );
      return data;
    },
    onSuccess: (res) => {
      toast.success("Sessions revoked", {
        id: toastIdRef.current,
        description: `Revoked ${res.revoked_sessions} active session(s) for ${user?.full_name ?? "user"}.`,
      });
      queryClient.invalidateQueries({ queryKey: ["admin-users"] });
      setOpen(false);
    },
    onError: (error: unknown) => {
      toast.error("Error", {
        id: toastIdRef.current,
        description: getApiErrorMessage(error, "Failed to revoke sessions"),
      });
    },
  });

  return (
    <Dialog open={open} onOpenChange={setOpen} aria-hidden={!open}>
      <DialogContent
        onOpenAutoFocus={(e) => e.preventDefault()}
        aria-label="Confirm Revoke Sessions Dialog"
      >
        <DialogHeader>
          <DialogTitle>Revoke Active Sessions</DialogTitle>
          <DialogDescription>
            This will invalidate all {user?.active_sessions ?? 0} active refresh
            session(s) for {user?.full_name ?? ""} ({user?.email ?? ""}).
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => setOpen(false)}
            disabled={revokeSessionsMutation.isPending}
            className="cursor-pointer"
          >
            <X className="h-4 w-4" />
            Cancel
          </Button>
          <Button
            type="button"
            variant="gradient"
            onClick={() => revokeSessionsMutation.mutate()}
            disabled={revokeSessionsMutation.isPending || !user}
            className="cursor-pointer"
          >
            {revokeSessionsMutation.isPending ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Revoking...
              </>
            ) : (
              <>
                <LogOut className="h-4 w-4" />
                Revoke Sessions
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default RevokeUserSessionsDialog;
