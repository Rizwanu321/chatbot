"use client";

import { useEffect, useRef } from "react";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2, Pencil, X } from "lucide-react";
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
import { Input } from "@components/ui/input";
import { ScrollArea } from "@components/ui/scroll-area";
import { type UpdateDocumentInput, UpdateDocumentSchema } from "@schemas/documents";
import { getApiErrorMessage } from "@lib/api-error";
import axios from "@config/axios";

type UpdateDocumentDialogProps = {
  document: DocumentItem | null;
  open: boolean;
  setOpen: (open: boolean) => void;
};

const UpdateDocumentDialog = ({
  document,
  open,
  setOpen,
}: UpdateDocumentDialogProps) => {
  const queryClient = useQueryClient();
  const toastIdRef = useRef<string | number | undefined>(undefined);

  const form = useForm<UpdateDocumentInput>({
    resolver: zodResolver(UpdateDocumentSchema),
    mode: "onTouched",
    defaultValues: { title: document?.title ?? "" },
  });

  useEffect(() => {
    if (document) {
      form.reset({ title: document.title });
    }
  }, [document, form]);

  const { mutate, isPending } = useMutation({
    mutationFn: async (payload: UpdateDocumentInput) => {
      toastIdRef.current = toast.loading("Updating document...", {
        description: "Please wait...",
      });
      return axios.put<DocumentItem>(`/api/documents/${document?.id}`, payload);
    },
    onSuccess: () => {
      toast.success("Success!", {
        id: toastIdRef.current,
        description: "Document renamed successfully.",
      });
      queryClient.invalidateQueries({ queryKey: ["documents"] });
      form.reset();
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
        aria-label="Rename Document Dialog"
        className="max-w-lg"
      >
        <DialogHeader>
          <DialogTitle>Rename document</DialogTitle>
          <DialogDescription>
            Update the display title used in your library and AI citations.
          </DialogDescription>
        </DialogHeader>

        <Form {...form}>
          <form
            id="update-document-form"
            onSubmit={form.handleSubmit((values) => mutate(values))}
            className="w-full"
          >
            <ScrollArea className="max-h-96 w-full">
              <div className="space-y-4 p-1">
                <FormField
                  control={form.control}
                  name="title"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>
                        Document Title <span className="text-destructive">*</span>
                      </FormLabel>
                      <FormControl>
                        <Input placeholder="Enter document title" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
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
            form="update-document-form"
            disabled={isPending}
            className="cursor-pointer"
          >
            {isPending ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Updating...
              </>
            ) : (
              <>
                <Pencil className="h-4 w-4" />
                Update
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default UpdateDocumentDialog;
