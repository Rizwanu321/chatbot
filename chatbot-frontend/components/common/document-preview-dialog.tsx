"use client";

import { Download, ExternalLink, FileText, Loader2, X } from "lucide-react";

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

type DocumentPreviewDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  document: DocumentDetail | null;
  initialPage?: number;
  isLoading?: boolean;
};

export function DocumentPreviewDialog({
  open,
  onOpenChange,
  title,
  document,
  initialPage,
  isLoading = false,
}: DocumentPreviewDialogProps) {
  const displayTitle = document?.title ?? title;
  const contentType = document?.content_type ?? "";
  const isPdf =
    contentType === "application/pdf" || displayTitle.toLowerCase().endsWith(".pdf");
  const isPreviewable =
    isPdf || contentType.startsWith("text/") || /\.(?:txt|md)$/i.test(displayTitle);

  const baseViewUrl = document?.view_url ?? null;
  const previewUrl = baseViewUrl
    ? isPdf && initialPage && initialPage > 0
      ? `${baseViewUrl}#page=${initialPage}`
      : baseViewUrl
    : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange} aria-hidden={!open}>
      <DialogContent
        onOpenAutoFocus={(e) => e.preventDefault()}
        aria-label="Document Preview Dialog"
        className="flex h-[85vh] w-[95vw] max-w-5xl flex-col gap-3 p-4 sm:p-6"
      >
        <DialogHeader className="pr-8">
          <DialogTitle className="flex min-w-0 items-center gap-2">
            <FileText className="h-5 w-5 shrink-0 text-indigo-500" />
            <span className="truncate">{displayTitle}</span>
            {isPdf && initialPage && initialPage > 0 && (
              <Badge variant="outline" className="shrink-0 text-[11px]">
                Page {initialPage}
              </Badge>
            )}
          </DialogTitle>
          <DialogDescription className="sr-only">Document preview</DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-hidden rounded-lg border border-border/70 bg-muted/20">
          {isLoading ? (
            <div className="flex h-full flex-col items-center justify-center gap-2.5 text-sm text-muted-foreground">
              <Loader2 className="h-6 w-6 animate-spin text-indigo-500" />
              <span>Loading document preview...</span>
            </div>
          ) : isPreviewable && previewUrl ? (
            <iframe
              key={previewUrl}
              src={previewUrl}
              title={displayTitle}
              className="h-full w-full bg-white"
            />
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
              <FileText className="h-10 w-10 text-muted-foreground/60" />
              <div className="space-y-1">
                <p className="text-sm font-medium text-foreground">
                  Inline preview is unavailable for this file type.
                </p>
                <p className="text-xs text-muted-foreground">
                  Download the original file to view it on your device.
                </p>
              </div>
              {document?.download_url && (
                <Button asChild variant="gradient" size="sm" className="cursor-pointer">
                  <a href={document.download_url} target="_blank" rel="noopener noreferrer">
                    <Download className="h-4 w-4" />
                    Download Original
                  </a>
                </Button>
              )}
            </div>
          )}
        </div>

        <DialogFooter className="flex-row items-center justify-between gap-2 sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            {previewUrl && (
              <Button asChild variant="outline" size="sm" className="cursor-pointer">
                <a href={previewUrl} target="_blank" rel="noopener noreferrer">
                  <ExternalLink className="h-4 w-4" />
                  Open in New Tab
                </a>
              </Button>
            )}
            {document?.download_url && (
              <Button asChild variant="outline" size="sm" className="cursor-pointer">
                <a href={document.download_url} target="_blank" rel="noopener noreferrer">
                  <Download className="h-4 w-4" />
                  Download
                </a>
              </Button>
            )}
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="cursor-pointer"
            onClick={() => onOpenChange(false)}
          >
            <X className="h-4 w-4" />
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
