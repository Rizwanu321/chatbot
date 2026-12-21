"use client";

import { useEffect } from "react";

import { type QueryFunctionContext, useQuery } from "@tanstack/react-query";
import { Download, ExternalLink, FileText, X } from "lucide-react";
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
import { ScrollArea } from "@components/ui/scroll-area";
import { Skeleton } from "@components/ui/skeleton";
import { DOCUMENT_STATUS_META } from "@data";
import { getApiErrorMessage } from "@lib/api-error";
import { formatDateTime } from "@lib/utils";
import axios from "@config/axios";

type DocumentDetailKey = ["document-detail", string];

type ViewDocumentDialogProps = {
  document: DocumentItem | null;
  open: boolean;
  setOpen: (open: boolean) => void;
};

const fetchDocumentDetail = async ({
  queryKey,
  signal,
}: QueryFunctionContext<DocumentDetailKey>): Promise<DocumentDetail> => {
  const [, id] = queryKey;
  const { data } = await axios.get<DocumentDetail>(`/api/documents/${id}`, { signal });
  return data;
};

const ViewDocumentDialog = ({
  document,
  open,
  setOpen,
}: ViewDocumentDialogProps) => {
  const { data, isLoading, isError, error } = useQuery<
    DocumentDetail,
    Error,
    DocumentDetail,
    DocumentDetailKey
  >({
    queryKey: ["document-detail", document?.id ?? ""],
    queryFn: fetchDocumentDetail,
    enabled: open && Boolean(document?.id),
    retry: 0,
  });

  useEffect(() => {
    if (isError && error) {
      toast.error(getApiErrorMessage(error, "Failed to load document details"));
    }
  }, [isError, error]);

  const detail = data ?? document;
  const statusMeta = detail
    ? DOCUMENT_STATUS_META[detail.status] ?? {
        label: detail.status,
        tone: "secondary" as const,
      }
    : null;

  return (
    <Dialog open={open} onOpenChange={setOpen} aria-hidden={!open}>
      <DialogContent
        onOpenAutoFocus={(e) => e.preventDefault()}
        aria-label="View Document Dialog"
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileText className="h-5 w-5 text-indigo-500" />
            Document details
          </DialogTitle>
          <DialogDescription>
            Metadata and secure download link for your private document.
          </DialogDescription>
        </DialogHeader>

        <ScrollArea className="max-h-96 w-full">
          <div className="space-y-4 p-1">
            {isLoading ? (
              <div className="space-y-3">
                <Skeleton className="h-6 w-2/3" />
                <Skeleton className="h-24 w-full" />
              </div>
            ) : detail ? (
              <div className="space-y-3 rounded-xl border border-border/70 bg-muted/30 p-4 text-sm">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-xs text-muted-foreground">Title</p>
                    <p className="font-semibold">{detail.title}</p>
                  </div>
                  {statusMeta && <Badge variant={statusMeta.tone}>{statusMeta.label}</Badge>}
                </div>

                <div className="grid grid-cols-2 gap-3 pt-2 text-xs">
                  <div>
                    <p className="text-muted-foreground">Indexed Chunks</p>
                    <p className="font-mono font-medium">{detail.chunk_count ?? 0}</p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">Version</p>
                    <p className="font-mono font-medium">v{detail.current_version}</p>
                  </div>
                  <div className="col-span-2">
                    <p className="text-muted-foreground">Uploaded At</p>
                    <p className="font-medium">{formatDateTime(detail.created_at)}</p>
                  </div>
                  <div className="col-span-2">
                    <p className="text-muted-foreground">Document ID</p>
                    <p className="break-all font-mono text-[11px] text-muted-foreground">
                      {detail.id}
                    </p>
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        </ScrollArea>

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
          {data?.view_url &&
            data.content_type !==
              "application/vnd.openxmlformats-officedocument.wordprocessingml.document" && (
              <Button asChild variant="outline" className="cursor-pointer">
                <a href={data.view_url} target="_blank" rel="noopener noreferrer">
                  <ExternalLink className="h-4 w-4" />
                  View Document
                </a>
              </Button>
            )}
          {data?.download_url && (
            <Button asChild variant="gradient" className="cursor-pointer">
              <a href={data.download_url} target="_blank" rel="noopener noreferrer">
                <Download className="h-4 w-4" />
                Download Original
              </a>
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default ViewDocumentDialog;
