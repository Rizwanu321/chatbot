"use client";

import { useRef } from "react";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2, Plus, X } from "lucide-react";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@components/ui/select";
import { Textarea } from "@components/ui/textarea";
import { type CreateFeedbackInput, CreateFeedbackSchema } from "@schemas/feedback";
import { getApiErrorMessage } from "@lib/api-error";
import axios from "@config/axios";

type CreateFeedbackDialogProps = {
  open: boolean;
  setOpen: (open: boolean) => void;
};

const CreateFeedbackDialog = ({ open, setOpen }: CreateFeedbackDialogProps) => {
  const queryClient = useQueryClient();
  const toastIdRef = useRef<string | number | undefined>(undefined);

  const form = useForm<CreateFeedbackInput>({
    resolver: zodResolver(CreateFeedbackSchema),
    defaultValues: {
      rating: 1,
      note: "",
      document_id: "",
      conversation_id: "",
    },
  });

  const { mutate, isPending } = useMutation({
    mutationFn: async (values: CreateFeedbackInput) => {
      toastIdRef.current = toast.loading("Submitting feedback...", {
        description: "Please wait...",
      });
      return axios.post("/api/feedback", {
        rating: values.rating,
        note: values.note,
        document_id: values.document_id || undefined,
        conversation_id: values.conversation_id || undefined,
      });
    },
    onSuccess: () => {
      toast.success("Success!", {
        id: toastIdRef.current,
        description: "Feedback submitted.",
      });
      queryClient.invalidateQueries({ queryKey: ["feedback"] });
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
        aria-label="Submit Feedback Dialog"
        className="max-w-lg"
      >
        <DialogHeader>
          <DialogTitle>Submit feedback</DialogTitle>
          <DialogDescription>
            Share quality feedback about your AI answers or document search experience.
          </DialogDescription>
        </DialogHeader>

        <Form {...form}>
          <form
            id="create-feedback-form"
            onSubmit={form.handleSubmit((values) => mutate(values))}
            className="w-full"
          >
            <ScrollArea className="max-h-96 w-full">
              <div className="space-y-4 p-1">
                <FormField
                  control={form.control}
                  name="rating"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>
                        Rating <span className="text-destructive">*</span>
                      </FormLabel>
                      <Select
                        value={String(field.value)}
                        onValueChange={(val) => field.onChange(Number(val))}
                      >
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="Select a rating" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="1">Positive (+1)</SelectItem>
                          <SelectItem value="0">Neutral (0)</SelectItem>
                          <SelectItem value="-1">Negative (-1)</SelectItem>
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="note"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Note</FormLabel>
                      <FormControl>
                        <Textarea
                          placeholder="Describe what worked well or what should be improved..."
                          rows={3}
                          {...field}
                        />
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
            form="create-feedback-form"
            disabled={isPending}
            className="cursor-pointer"
          >
            {isPending ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Saving...
              </>
            ) : (
              <>
                <Plus className="h-4 w-4" />
                Submit Feedback
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default CreateFeedbackDialog;
