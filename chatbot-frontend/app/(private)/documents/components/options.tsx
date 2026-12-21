"use client";

import { useRef, useState } from "react";
import Link from "next/link";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Eye, MoreHorizontal, Pencil, RefreshCw, Sparkles, Trash2 } from "lucide-react";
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

import DeleteDocumentDialog from "./delete-document-dialog";
import UpdateDocumentDialog from "./update-document-dialog";
import ViewDocumentDialog from "./view-document-dialog";

type OptionsProps = {
  document: DocumentItem;
};

const Options = ({ document }: OptionsProps) => {
  const queryClient = useQueryClient();
  const toastIdRef = useRef<string | number | undefined>(undefined);
  const [openView, setOpenView] = useState(false);
  const [openUpdate, setOpenUpdate] = useState(false);
  const [openDelete, setOpenDelete] = useState(false);

  const retryIngestMutation = useMutation({
    mutationFn: async () => {
      toastIdRef.current = toast.loading("Indexing document...", {
        description: "Please wait...",
      });
      return axios.post("/api/documents/complete", { document_id: document.id });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["documents"] });
      toast.success("Success!", {
        id: toastIdRef.current,
        description: "Document indexed successfully.",
      });
    },
    onError: (error: unknown) => {
      toast.error("Error!", {
        id: toastIdRef.current,
        description: getApiErrorMessage(error, "Ingestion failed"),
      });
    },
  });

  const canRetry = document.status === "pending" || document.status === "failed";

  return (
    <>
      {openView && (
        <ViewDocumentDialog
          document={document}
          open={openView}
          setOpen={setOpenView}
        />
      )}
      {openUpdate && (
        <UpdateDocumentDialog
          document={document}
          open={openUpdate}
          setOpen={setOpenUpdate}
        />
      )}
      {openDelete && (
        <DeleteDocumentDialog
          document={document}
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
            onClick={() => setOpenView(true)}
            className="cursor-pointer gap-2"
          >
            <Eye className="h-4 w-4" />
            View / Download
          </DropdownMenuItem>
          {document.status === "ready" && (
            <DropdownMenuItem asChild>
              <Link
                href={`/chat?doc=${encodeURIComponent(document.id)}&prompt=${encodeURIComponent(`Summarize ${document.title}`)}`}
                className="flex cursor-pointer items-center gap-2"
              >
                <Sparkles className="h-4 w-4" />
                Summarize in Chat
              </Link>
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            onClick={() => setOpenUpdate(true)}
            className="cursor-pointer gap-2"
          >
            <Pencil className="h-4 w-4" />
            Rename
          </DropdownMenuItem>
          {canRetry && (
            <DropdownMenuItem
              onClick={() => retryIngestMutation.mutate()}
              disabled={retryIngestMutation.isPending}
              className="cursor-pointer gap-2"
            >
              <RefreshCw className="h-4 w-4" />
              Complete / Retry Indexing
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onClick={() => setOpenDelete(true)}
            className="cursor-pointer gap-2 text-destructive focus:text-destructive"
          >
            <Trash2 className="h-4 w-4" />
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
};

export default Options;
