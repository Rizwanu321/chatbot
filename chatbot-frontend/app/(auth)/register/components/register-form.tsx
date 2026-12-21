"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowRight,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
  User,
} from "lucide-react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";

import { Button } from "@components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@components/ui/card";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@components/ui/form";
import { Input } from "@components/ui/input";
import { type CreateAccountInput, CreateAccountSchema } from "@schemas/auth";
import { APP_NAME } from "@data";
import { getApiErrorMessage } from "@lib/api-error";
import axios from "@config/axios";

const RegisterForm = () => {
  const router = useRouter();
  const queryClient = useQueryClient();
  const toastIdRef = useRef<string | number | undefined>(undefined);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const form = useForm<CreateAccountInput>({
    resolver: zodResolver(CreateAccountSchema),
    mode: "onTouched",
    defaultValues: {
      full_name: "",
      email: "",
      password: "",
      confirm_password: "",
    },
  });

  const registerMutation = useMutation({
    mutationFn: async (payload: Omit<CreateAccountInput, "confirm_password">) => {
      toastIdRef.current = toast.loading("Creating account...", {
        description: "Please wait...",
      });
      return axios.post<AuthResponse>("/api/auth/register", payload);
    },
    onMutate: () => {
      setServerError(null);
    },
    onSuccess: ({ data }) => {
      queryClient.clear();
      form.reset();
      toast.success("Success!", {
        id: toastIdRef.current,
        description: `Account created! Welcome, ${data.user.full_name}.`,
      });
      router.push("/chat");
      router.refresh();
    },
    onError: (error: unknown) => {
      const message = getApiErrorMessage(error, "Registration failed");
      setServerError(message);
      toast.error("Error!", {
        id: toastIdRef.current,
        description: message,
      });
    },
  });

  const onSubmit = (values: CreateAccountInput) => {
    registerMutation.mutate({
      full_name: values.full_name,
      email: values.email,
      password: values.password,
    });
  };

  return (
    <Card className="w-full border-border/80 bg-card/95 shadow-xl backdrop-blur-sm">
      <CardHeader className="space-y-1 p-5 pb-3 sm:p-6 sm:pb-4">
        <CardTitle className="text-xl font-bold tracking-tight sm:text-2xl">
          Create an account
        </CardTitle>
        <CardDescription>
          Create your private {APP_NAME} workspace to upload and chat with
          documents.
        </CardDescription>
      </CardHeader>
      <Form {...form}>
        <form noValidate onSubmit={form.handleSubmit(onSubmit)}>
          <CardContent className="space-y-3.5 px-5 pb-4 sm:space-y-4 sm:px-6">
            {serverError && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-xs text-destructive"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{serverError}</span>
              </div>
            )}

            <FormField
              control={form.control}
              name="full_name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    Full name <span className="text-destructive">*</span>
                  </FormLabel>
                  <FormControl>
                    <Input
                      startContent={<User className="h-4 w-4" />}
                      placeholder="Jane Doe"
                      className="h-10 text-base sm:text-sm"
                      autoComplete="name"
                      {...field}
                      onChange={(e) => {
                        if (serverError) setServerError(null);
                        field.onChange(e);
                      }}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="email"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    Email <span className="text-destructive">*</span>
                  </FormLabel>
                  <FormControl>
                    <Input
                      startContent={<Mail className="h-4 w-4" />}
                      type="email"
                      placeholder="you@example.com"
                      className="h-10 text-base sm:text-sm"
                      autoComplete="email"
                      {...field}
                      onChange={(e) => {
                        if (serverError) setServerError(null);
                        field.onChange(e);
                      }}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="password"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    Password <span className="text-destructive">*</span>
                  </FormLabel>
                  <FormControl>
                    <Input
                      startContent={<Lock className="h-4 w-4" />}
                      endContent={
                        <button
                          type="button"
                          aria-label={showPassword ? "Hide password" : "Show password"}
                          onClick={() => setShowPassword((prev) => !prev)}
                          className="rounded-md p-1 text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          {showPassword ? (
                            <EyeOff className="h-4 w-4" />
                          ) : (
                            <Eye className="h-4 w-4" />
                          )}
                        </button>
                      }
                      type={showPassword ? "text" : "password"}
                      placeholder="Min 8 chars, upper, lower & number"
                      className="h-10 pr-11 text-base sm:text-sm"
                      autoComplete="new-password"
                      {...field}
                      onChange={(e) => {
                        if (serverError) setServerError(null);
                        field.onChange(e);
                      }}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="confirm_password"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    Confirm password <span className="text-destructive">*</span>
                  </FormLabel>
                  <FormControl>
                    <Input
                      startContent={<Lock className="h-4 w-4" />}
                      endContent={
                        <button
                          type="button"
                          aria-label={
                            showConfirmPassword
                              ? "Hide confirm password"
                              : "Show confirm password"
                          }
                          onClick={() => setShowConfirmPassword((prev) => !prev)}
                          className="rounded-md p-1 text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          {showConfirmPassword ? (
                            <EyeOff className="h-4 w-4" />
                          ) : (
                            <Eye className="h-4 w-4" />
                          )}
                        </button>
                      }
                      type={showConfirmPassword ? "text" : "password"}
                      placeholder="Re-enter your password"
                      className="h-10 pr-11 text-base sm:text-sm"
                      autoComplete="new-password"
                      {...field}
                      onChange={(e) => {
                        if (serverError) setServerError(null);
                        field.onChange(e);
                      }}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </CardContent>
          <CardFooter className="flex flex-col gap-3.5 px-5 pb-5 pt-2 sm:gap-4 sm:px-6 sm:pb-6">
            <Button
              type="submit"
              variant="gradient"
              className="h-10 w-full cursor-pointer"
              disabled={registerMutation.isPending}
            >
              {registerMutation.isPending ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Creating account...
                </>
              ) : (
                <>
                  Create account
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </Button>
            <p className="text-center text-sm text-muted-foreground">
              Already have an account?{" "}
              <Link
                href="/login"
                className="font-medium text-primary underline-offset-4 hover:underline"
              >
                Sign in
              </Link>
            </p>
            <p className="flex flex-wrap items-center justify-center gap-1.5 text-center text-[11px] text-muted-foreground">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
              Protected with Argon2 &amp; HttpOnly JWT sessions
            </p>
          </CardFooter>
        </form>
      </Form>
    </Card>
  );
};

export default RegisterForm;
