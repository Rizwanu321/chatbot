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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@components/ui/select";
import { type UpdateUserInput, UpdateUserSchema } from "@schemas/users";
import { ROLES } from "@data";
import { getApiErrorMessage } from "@lib/api-error";
import axios from "@config/axios";

type UpdateUserDialogProps = {
  user: AdminUserItem | null;
  session: AuthSession | null;
  open: boolean;
  setOpen: (open: boolean) => void;
};

const UpdateUserDialog = ({
  user,
  session,
  open,
  setOpen,
}: UpdateUserDialogProps) => {
  const queryClient = useQueryClient();
  const toastIdRef = useRef<string | number | undefined>(undefined);
  const isSelf = Boolean(user && session?.id && user.id === session.id);

  const form = useForm<UpdateUserInput>({
    resolver: zodResolver(UpdateUserSchema),
    mode: "onTouched",
    defaultValues: {
      full_name: user?.full_name ?? "",
      role: user?.roles?.includes(ROLES.ADMIN) ? "admin" : "user",
      is_active: user?.is_active ?? true,
    },
  });

  useEffect(() => {
    if (user) {
      form.reset({
        full_name: user.full_name,
        role: user.roles?.includes(ROLES.ADMIN) ? "admin" : "user",
        is_active: user.is_active,
      });
    }
  }, [user, form]);

  const { mutate, isPending } = useMutation({
    mutationFn: async (values: UpdateUserInput) => {
      toastIdRef.current = toast.loading("Updating user...", {
        description: "Saving changes...",
      });
      const { data } = await axios.put<AdminUserItem>(
        `/api/admin/users/${user?.id}`,
        values,
      );
      return data;
    },
    onSuccess: (updated) => {
      toast.success("User updated", {
        id: toastIdRef.current,
        description: `${updated.full_name} has been updated.`,
      });
      queryClient.invalidateQueries({ queryKey: ["admin-users"] });
      queryClient.invalidateQueries({ queryKey: ["admin-metrics"] });
      form.reset();
      setOpen(false);
    },
    onError: (error: unknown) => {
      toast.error("Error", {
        id: toastIdRef.current,
        description: getApiErrorMessage(error, "Failed to update user"),
      });
    },
  });

  return (
    <Dialog open={open} onOpenChange={setOpen} aria-hidden={!open}>
      <DialogContent
        onOpenAutoFocus={(e) => e.preventDefault()}
        aria-label="Update User Dialog"
        className="max-w-lg"
      >
        <DialogHeader>
          <DialogTitle>Edit User</DialogTitle>
          <DialogDescription>
            Update display name, workspace role, or account access for{" "}
            <span className="font-medium text-foreground">{user?.email}</span>.
          </DialogDescription>
        </DialogHeader>

        <Form {...form}>
          <form
            id="update-user-form"
            onSubmit={form.handleSubmit((values) => mutate(values))}
            className="w-full"
          >
            <ScrollArea className="max-h-96 w-full">
              <div className="space-y-4 p-1">
                <FormField
                  control={form.control}
                  name="full_name"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>
                        Full Name <span className="text-destructive">*</span>
                      </FormLabel>
                      <FormControl>
                        <Input placeholder="Full name" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <FormField
                    control={form.control}
                    name="role"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>
                          Role <span className="text-destructive">*</span>
                        </FormLabel>
                        <Select
                          value={field.value}
                          onValueChange={field.onChange}
                          disabled={isSelf}
                        >
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue placeholder="Select role" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="user">Member</SelectItem>
                            <SelectItem value="admin">Admin</SelectItem>
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="is_active"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>
                          Status <span className="text-destructive">*</span>
                        </FormLabel>
                        <Select
                          value={field.value ? "active" : "inactive"}
                          onValueChange={(val) => field.onChange(val === "active")}
                          disabled={isSelf}
                        >
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue placeholder="Select status" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="active">Active</SelectItem>
                            <SelectItem value="inactive">Inactive</SelectItem>
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                {isSelf && (
                  <p className="rounded-lg border border-border/70 bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                    Role and status cannot be modified for your own active admin account.
                  </p>
                )}
              </div>
            </ScrollArea>
          </form>
        </Form>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => setOpen(false)}
            disabled={isPending}
            className="cursor-pointer"
          >
            <X className="h-4 w-4" />
            Cancel
          </Button>
          <Button
            type="submit"
            variant="gradient"
            form="update-user-form"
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

export default UpdateUserDialog;
