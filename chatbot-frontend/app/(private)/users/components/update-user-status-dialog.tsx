"use client";

import { useRef } from "react";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2, UserCheck, UserX, X } from "lucide-react";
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

type UpdateUserStatusDialogProps = {
  user: AdminUserItem | null;
  open: boolean;
  setOpen: (open: boolean) => void;
};

const UpdateUserStatusDialog = ({
  user,
  open,
  setOpen,
}: UpdateUserStatusDialogProps) => {
  const queryClient = useQueryClient();
  const toastIdRef = useRef<string | number | undefined>(undefined);

  const toggleStatusMutation = useMutation({
    mutationFn: async () => {
      if (!user) {
        throw new Error("No user selected.");
      }
      const nextActive = !user.is_active;
      toastIdRef.current = toast.loading(
        nextActive ? "Activating user..." : "Deactivating user...",
        { description: "Please wait..." },
      );
      const { data } = await axios.put<AdminUserItem>(
        `/api/admin/users/${user.id}`,
        { is_active: nextActive },
      );
      return data;
    },
    onSuccess: (updated) => {
      toast.success(updated.is_active ? "User activated" : "User deactivated", {
        id: toastIdRef.current,
        description: updated.is_active
          ? `${updated.full_name} can now sign in.`
          : `${updated.full_name} has been deactivated and signed out.`,
      });
      queryClient.invalidateQueries({ queryKey: ["admin-users"] });
      queryClient.invalidateQueries({ queryKey: ["admin-metrics"] });
      setOpen(false);
    },
    onError: (error: unknown) => {
      toast.error("Error", {
        id: toastIdRef.current,
        description: getApiErrorMessage(error, "Failed to update user status"),
      });
    },
  });

  return (
    <Dialog open={open} onOpenChange={setOpen} aria-hidden={!open}>
      <DialogContent
        onOpenAutoFocus={(e) => e.preventDefault()}
        aria-label="Confirm User Status Dialog"
      >
        <DialogHeader>
          <DialogTitle>
            {user?.is_active ? "Deactivate User" : "Activate User"}
          </DialogTitle>
          <DialogDescription>
            {user?.is_active
              ? `Deactivating ${user.full_name} (${user.email}) will immediately revoke their active sessions and block future sign-ins.`
              : `Activating ${user?.full_name ?? ""} (${user?.email ?? ""}) will restore their access to the workspace.`}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => setOpen(false)}
            disabled={toggleStatusMutation.isPending}
            className="cursor-pointer"
          >
            <X className="h-4 w-4" />
            Cancel
          </Button>
          <Button
            type="button"
            variant="gradient"
            onClick={() => toggleStatusMutation.mutate()}
            disabled={toggleStatusMutation.isPending || !user}
            className="cursor-pointer"
          >
            {toggleStatusMutation.isPending ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Processing...
              </>
            ) : user?.is_active ? (
              <>
                <UserX className="h-4 w-4" />
                Deactivate
              </>
            ) : (
              <>
                <UserCheck className="h-4 w-4" />
                Activate
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default UpdateUserStatusDialog;
