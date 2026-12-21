"use client";

import { useRef, useState } from "react";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Eye, MoreHorizontal, RotateCcw, ShieldCheck, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@components/ui/dropdown-menu";
import { getApiErrorMessage } from "@lib/api-error";
import axios from "@config/axios";

import DeleteApprovalDialog from "./delete-approval-dialog";
import UpdateApprovalDialog from "./update-approval-dialog";
import ViewApprovalDialog from "./view-approval-dialog";

type OptionsProps = {
  approval: ApprovalItem;
  canModerate: boolean;
  isAdmin: boolean;
};

const Options = ({ approval, canModerate, isAdmin }: OptionsProps) => {
  const queryClient = useQueryClient();
  const toastIdRef = useRef<string | number | undefined>(undefined);
  const [openView, setOpenView] = useState(false);
  const [openDecide, setOpenDecide] = useState(false);
  const [openDelete, setOpenDelete] = useState(false);
  const [currentApproval, setCurrentApproval] = useState<ApprovalItem>(approval);

  const canDelete = isAdmin || approval.status === "pending";
  const canRetry =
    isAdmin &&
    approval.status === "approved" &&
    approval.action_payload?.type === "send_email" &&
    (approval.action_payload?.delivery_status === "failed" ||
      approval.executed === false);
  const isCancel = approval.status === "pending" && !isAdmin;

  const retryMutation = useMutation({
    mutationFn: async (item: ApprovalItem) => {
      toastIdRef.current = toast.loading("Retrying email delivery...", {
        description: "Please wait...",
      });
      const { data } = await axios.post<ApprovalDecisionResponse>(
        `/api/approvals/${item.id}/retry`,
      );
      return data;
    },
    onSuccess: (res, item) => {
      queryClient.invalidateQueries({ queryKey: ["approvals"] });
      queryClient.invalidateQueries({ queryKey: ["approvals-pending-count"] });
      if (item.conversation_id) {
        queryClient.invalidateQueries({
          queryKey: ["conversation-messages", item.conversation_id],
        });
      }
      queryClient.invalidateQueries({ queryKey: ["conversations"] });
      setCurrentApproval((prev) => ({
        ...prev,
        executed: res.executed,
        action_payload: res.action_payload ?? prev.action_payload,
        result_answer: res.result_answer ?? prev.result_answer,
        result_sources: res.result_sources ?? prev.result_sources,
      }));
      if (res.executed) {
        toast.success("Success!", {
          id: toastIdRef.current,
          description:
            res.action_payload?.delivery_status === "simulated"
              ? "Email simulated (console mode)."
              : "Email delivered successfully.",
        });
      } else {
        toast.warning("Warning", {
          id: toastIdRef.current,
          description: res.execution_error ?? "Email retry failed.",
        });
      }
    },
    onError: (err: unknown) => {
      toast.error("Error!", {
        id: toastIdRef.current,
        description: getApiErrorMessage(err, "Failed to retry email delivery"),
      });
    },
  });

  return (
    <>
      {openView && (
        <ViewApprovalDialog
          approval={currentApproval.id === approval.id ? currentApproval : approval}
          open={openView}
          setOpen={setOpenView}
          canRetry={canRetry}
          isRetrying={retryMutation.isPending}
          onRetry={(item) => retryMutation.mutate(item)}
        />
      )}
      {openDecide && (
        <UpdateApprovalDialog
          approval={approval}
          open={openDecide}
          setOpen={setOpenDecide}
        />
      )}
      {openDelete && (
        <DeleteApprovalDialog
          approval={approval}
          isAdmin={isAdmin}
          open={openDelete}
          setOpen={setOpenDelete}
        />
      )}

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" className="h-8 w-8 cursor-pointer p-0">
            <span className="sr-only">Open menu</span>
            <MoreHorizontal className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuLabel>Actions</DropdownMenuLabel>
          <DropdownMenuItem
            onClick={() => {
              setCurrentApproval(approval);
              setOpenView(true);
            }}
            className="cursor-pointer gap-2"
          >
            <Eye className="h-4 w-4" />
            View Request
          </DropdownMenuItem>
          {canModerate && approval.status === "pending" && (
            <DropdownMenuItem
              onClick={() => setOpenDecide(true)}
              className="cursor-pointer gap-2"
            >
              <ShieldCheck className="h-4 w-4" />
              Review &amp; Decide
            </DropdownMenuItem>
          )}
          {canRetry && (
            <DropdownMenuItem
              disabled={retryMutation.isPending}
              onClick={() => retryMutation.mutate(approval)}
              className="cursor-pointer gap-2"
            >
              <RotateCcw className="h-4 w-4" />
              {retryMutation.isPending ? "Retrying..." : "Retry Send"}
            </DropdownMenuItem>
          )}
          {canDelete && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={() => setOpenDelete(true)}
                className="cursor-pointer gap-2 text-destructive focus:text-destructive"
              >
                <Trash2 className="h-4 w-4" />
                {isCancel ? "Cancel Request" : "Delete"}
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
};

export default Options;
