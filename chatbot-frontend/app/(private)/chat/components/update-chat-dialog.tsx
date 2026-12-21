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
import { type UpdateConversationInput, UpdateConversationSchema } from "@schemas/chat";
import { getApiErrorMessage } from "@lib/api-error";
import axios from "@config/axios";

type UpdateChatDialogProps = {
  conversation: ConversationItem | null;
  open: boolean;
  setOpen: (open: boolean) => void;
};

const UpdateChatDialog = ({
  conversation,
  open,
  setOpen,
}: UpdateChatDialogProps) => {
  const queryClient = useQueryClient();
  const toastIdRef = useRef<string | number | undefined>(undefined);

  const form = useForm<UpdateConversationInput>({
    resolver: zodResolver(UpdateConversationSchema),
    mode: "onTouched",
    defaultValues: { title: conversation?.title ?? "" },
  });

  useEffect(() => {
    if (conversation) {
      form.reset({ title: conversation.title });
    }
  }, [conversation, form]);

  const { mutate, isPending } = useMutation({
    mutationFn: async (payload: UpdateConversationInput) => {
      toastIdRef.current = toast.loading("Renaming conversation...", {
        description: "Please wait...",
      });
      return axios.put<ConversationItem>(`/api/conversations/${conversation?.id}`, payload);
    },
    onSuccess: () => {
      toast.success("Success!", {
        id: toastIdRef.current,
        description: "Conversation renamed.",
      });
      queryClient.invalidateQueries({ queryKey: ["conversations"] });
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
        aria-label="Rename Conversation Dialog"
        className="max-w-lg"
      >
        <DialogHeader>
          <DialogTitle>Rename conversation</DialogTitle>
          <DialogDescription>
            Update the title shown in your conversation history.
          </DialogDescription>
        </DialogHeader>

        <Form {...form}>
          <form
            id="update-chat-form"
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
                        Title <span className="text-destructive">*</span>
                      </FormLabel>
                      <FormControl>
                        <Input placeholder="Conversation title" {...field} />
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
            form="update-chat-form"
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

export default UpdateChatDialog;
