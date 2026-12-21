"use client";

import { useRef, useState } from "react";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Loader2, Plus, UploadCloud, X } from "lucide-react";
import { useForm } from "react-hook-form";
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
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@components/ui/form";
import { ScrollArea } from "@components/ui/scroll-area";
import { type CreateDocumentInput, CreateDocumentSchema } from "@schemas/documents";
import { ALLOWED_UPLOAD_EXTENSIONS } from "@data";
import { getApiErrorMessage } from "@lib/api-error";
import { cn, formatBytes } from "@lib/utils";
import axios, { s3Axios } from "@config/axios";

type CreateDocumentDialogProps = {
  open: boolean;
  setOpen: (open: boolean) => void;
};

const CreateDocumentDialog = ({ open, setOpen }: CreateDocumentDialogProps) => {
  const queryClient = useQueryClient();
  const toastIdRef = useRef<string | number | undefined>(undefined);
  const [progress, setProgress] = useState(0);
  const [stage, setStage] = useState<"idle" | "presign" | "uploading" | "ingesting">("idle");
  const [isDragging, setIsDragging] = useState(false);

  const form = useForm<CreateDocumentInput>({
    resolver: zodResolver(CreateDocumentSchema),
  });

  const selectedFile = form.watch("file");

  const { mutate, isPending } = useMutation({
    mutationFn: async ({ file }: CreateDocumentInput) => {
      toastIdRef.current = toast.loading("Uploading document...", {
        description: "Preparing secure upload URL...",
      });
      setStage("presign");
      setProgress(10);
      const { data: presigned } = await axios.post<PresignedUploadResponse>(
        "/api/documents/uploads",
        { filename: file.name },
      );

      setStage("uploading");
      await s3Axios.put(presigned.upload_url, file, {
        headers: presigned.headers,
        onUploadProgress: (evt) => {
          if (evt.total) {
            const pct = Math.min(85, Math.round((evt.loaded / evt.total) * 75) + 10);
            setProgress(pct);
          }
        },
      });

      setStage("ingesting");
      setProgress(92);
      await axios.post("/api/documents/complete", {
        document_id: presigned.document_id,
      });
      setProgress(100);
    },
    onSuccess: () => {
      toast.success("Success!", {
        id: toastIdRef.current,
        description: "Document uploaded and indexed successfully.",
      });
      queryClient.invalidateQueries({ queryKey: ["documents"] });
      form.reset();
      setStage("idle");
      setProgress(0);
      setOpen(false);
    },
    onError: (error: unknown) => {
      setStage("idle");
      setProgress(0);
      toast.error("Error!", {
        id: toastIdRef.current,
        description: getApiErrorMessage(error, "Upload failed"),
      });
    },
  });

  const stageLabel =
    stage === "presign"
      ? "Preparing secure upload URL..."
      : stage === "uploading"
        ? `Uploading to S3 (${progress}%)...`
        : stage === "ingesting"
          ? "Chunking & embedding document..."
          : "";

  return (
    <Dialog
      open={open}
      aria-hidden={!open}
      onOpenChange={(nextOpen) => {
        if (!isPending) {
          if (!nextOpen) {
            form.reset();
            setStage("idle");
            setProgress(0);
          }
          setOpen(nextOpen);
        }
      }}
    >
      <DialogContent
        onOpenAutoFocus={(e) => e.preventDefault()}
        aria-label="Upload Document Dialog"
        className="max-w-lg"
      >
        <DialogHeader>
          <DialogTitle>Upload private document</DialogTitle>
          <DialogDescription>
            Supported formats: PDF, DOCX, TXT, MD (max 10 MB). Stored privately for your
            account.
          </DialogDescription>
        </DialogHeader>

        <Form {...form}>
          <form
            id="create-document-form"
            onSubmit={form.handleSubmit((values) => mutate(values))}
            className="w-full"
          >
            <ScrollArea className="max-h-96 w-full">
              <div className="space-y-4 p-1">
                <FormField
                  control={form.control}
                  name="file"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>
                        Document File <span className="text-destructive">*</span>
                      </FormLabel>
                      <FormControl>
                        <label
                          onDragOver={(e) => {
                            e.preventDefault();
                            setIsDragging(true);
                          }}
                          onDragLeave={() => setIsDragging(false)}
                          onDrop={(e) => {
                            e.preventDefault();
                            setIsDragging(false);
                            const dropped = e.dataTransfer.files?.[0];
                            if (dropped) {
                              field.onChange(dropped);
                            }
                          }}
                          className={cn(
                            "flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed p-8 text-center transition-colors",
                            isDragging
                              ? "border-indigo-500 bg-indigo-500/10"
                              : "border-border hover:border-indigo-500/50 hover:bg-muted/30",
                          )}
                        >
                          <input
                            type="file"
                            accept={ALLOWED_UPLOAD_EXTENSIONS.join(",")}
                            className="sr-only"
                            disabled={isPending}
                            onChange={(e) => {
                              const picked = e.target.files?.[0];
                              if (picked) {
                                field.onChange(picked);
                              }
                            }}
                          />

                          {selectedFile ? (
                            <div className="space-y-1">
                              <CheckCircle2 className="mx-auto h-8 w-8 text-emerald-500" />
                              <p className="text-sm font-medium">{selectedFile.name}</p>
                              <p className="text-xs text-muted-foreground">
                                {formatBytes(selectedFile.size)} &bull; Click or drop to replace
                              </p>
                            </div>
                          ) : (
                            <div className="space-y-2">
                              <UploadCloud className="mx-auto h-9 w-9 text-indigo-500" />
                              <p className="text-sm font-medium">
                                Drop your file here, or click to browse
                              </p>
                              <p className="text-xs text-muted-foreground">
                                PDF, DOCX, TXT, or Markdown up to 10 MB
                              </p>
                            </div>
                          )}
                        </label>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {isPending && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs text-muted-foreground">
                      <span>{stageLabel}</span>
                      <span>{progress}%</span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-indigo-600 to-violet-600 transition-all duration-300"
                        style={{ width: `${progress}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>
            </ScrollArea>
          </form>
        </Form>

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
            type="submit"
            variant="gradient"
            form="create-document-form"
            disabled={isPending}
            className="cursor-pointer"
          >
            {isPending ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Processing...
              </>
            ) : (
              <>
                <Plus className="h-4 w-4" />
                Upload &amp; Index
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default CreateDocumentDialog;
