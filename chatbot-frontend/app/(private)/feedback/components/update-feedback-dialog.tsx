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
import { ScrollArea } from "@components/ui/scroll-area";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@components/ui/select";
import { Textarea } from "@components/ui/textarea";
import { type UpdateFeedbackInput, UpdateFeedbackSchema } from "@schemas/feedback";
import { getApiErrorMessage } from "@lib/api-error";
import axios from "@config/axios";

type UpdateFeedbackDialogProps = {
  feedback: FeedbackItem | null;
  open: boolean;
  setOpen: (open: boolean) => void;
};

const UpdateFeedbackDialog = ({
  feedback,
  open,
  setOpen,
}: UpdateFeedbackDialogProps) => {
  const queryClient = useQueryClient();
  const toastIdRef = useRef<string | number | undefined>(undefined);

  const form = useForm<UpdateFeedbackInput>({
    resolver: zodResolver(UpdateFeedbackSchema),
    mode: "onTouched",
    defaultValues: {
      rating: 1,
      note: "",
    },
  });

  useEffect(() => {
    if (feedback) {
      const normalizedRating: 1 | 0 | -1 =
        feedback.rating === 1 ? 1 : feedback.rating === -1 ? -1 : 0;
      form.reset({
        rating: normalizedRating,
        note: feedback.note ?? "",
      });
    }
  }, [feedback, form]);

  const { mutate, isPending } = useMutation({
    mutationFn: async (values: UpdateFeedbackInput) => {
      toastIdRef.current = toast.loading("Updating feedback...", {
        description: "Please wait...",
      });
      return axios.put<FeedbackItem>(`/api/feedback/${feedback?.id}`, values);
    },
    onSuccess: () => {
      toast.success("Success!", {
        id: toastIdRef.current,
        description: "Feedback updated.",
      });
      queryClient.invalidateQueries({ queryKey: ["feedback"] });
      queryClient.invalidateQueries({ queryKey: ["conversation-messages"] });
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
        aria-label="Update Feedback Dialog"
        className="max-w-lg"
      >
        <DialogHeader>
          <DialogTitle>Edit feedback</DialogTitle>
          <DialogDescription>
            Update your rating or feedback note for this entry.
          </DialogDescription>
        </DialogHeader>

        <Form {...form}>
          <form
            id="update-feedback-form"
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
                          placeholder="Update your note..."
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
            form="update-feedback-form"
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

export default UpdateFeedbackDialog;
