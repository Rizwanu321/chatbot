"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  Circle,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  LogOut,
  Monitor,
  Moon,
  Palette,
  ShieldCheck,
  Sun,
  UserCheck,
} from "lucide-react";
import { useTheme } from "next-themes";
import { useForm } from "react-hook-form";
import { toast } from "sonner";

import { Avatar, AvatarFallback } from "@components/ui/avatar";
import { Badge } from "@components/ui/badge";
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
import {
  type UpdatePasswordInput,
  UpdatePasswordSchema,
  type UpdateProfileInput,
  UpdateProfileSchema,
} from "@schemas/auth";
import { ADMIN_ROLES } from "@data";
import { getApiErrorMessage } from "@lib/api-error";
import { cn, formatDateTime, getInitials } from "@lib/utils";
import axios from "@config/axios";

const THEME_OPTIONS = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "System", icon: Monitor },
] as const;

type ProfileSettingsProps = {
  session: AuthSession;
};

const ProfileSettings = ({ session }: ProfileSettingsProps) => {
  const router = useRouter();
  const queryClient = useQueryClient();
  const toastIdRef = useRef<string | number | undefined>(undefined);
  const { theme, setTheme } = useTheme();

  const [currentUser, setCurrentUser] = useState<UserSession>(session);
  const [mounted, setMounted] = useState(false);
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    setCurrentUser(session);
  }, [session]);

  const isAdmin = ADMIN_ROLES.some((role: string) =>
    currentUser?.roles?.includes(role),
  );

  const profileForm = useForm<UpdateProfileInput>({
    resolver: zodResolver(UpdateProfileSchema),
    mode: "onTouched",
    defaultValues: {
      full_name: session.full_name,
    },
  });

  const passwordForm = useForm<UpdatePasswordInput>({
    resolver: zodResolver(UpdatePasswordSchema),
    mode: "onTouched",
    defaultValues: {
      current_password: "",
      new_password: "",
      confirm_new_password: "",
    },
  });

  const watchedFullName = (profileForm.watch("full_name") ?? "").trim();
  const isNameChanged =
    watchedFullName.length >= 2 && watchedFullName !== currentUser.full_name;

  const newPasswordValue = passwordForm.watch("new_password") ?? "";
  const passwordChecks = [
    { label: "At least 8 characters", met: newPasswordValue.length >= 8 },
    { label: "One uppercase letter (A-Z)", met: /[A-Z]/.test(newPasswordValue) },
    { label: "One lowercase letter (a-z)", met: /[a-z]/.test(newPasswordValue) },
    { label: "One number (0-9)", met: /\d/.test(newPasswordValue) },
  ];

  const updateProfileMutation = useMutation({
    mutationFn: async (payload: UpdateProfileInput) => {
      toastIdRef.current = toast.loading("Updating profile...", {
        description: "Please wait...",
      });
      const { data } = await axios.put<AuthSession>("/api/auth/me", payload);
      return data;
    },
    onSuccess: (updated) => {
      setCurrentUser(updated);
      profileForm.reset({ full_name: updated.full_name });
      toast.success("Success!", {
        id: toastIdRef.current,
        description: "Profile updated.",
      });
      router.refresh();
    },
    onError: (error: unknown) => {
      toast.error("Error!", {
        id: toastIdRef.current,
        description: getApiErrorMessage(error),
      });
    },
  });

  const updatePasswordMutation = useMutation({
    mutationFn: async (payload: { current_password: string; new_password: string }) => {
      toastIdRef.current = toast.loading("Updating password...", {
        description: "Please wait...",
      });
      const { data } = await axios.put<AuthSession>("/api/auth/me", payload);
      return data;
    },
    onSuccess: (updated) => {
      setCurrentUser(updated);
      passwordForm.reset();
      setShowCurrentPassword(false);
      setShowNewPassword(false);
      setShowConfirmPassword(false);
      toast.success("Success!", {
        id: toastIdRef.current,
        description: "Password updated. Other active sessions were signed out.",
      });
      router.refresh();
    },
    onError: (error: unknown) => {
      toast.error("Error!", {
        id: toastIdRef.current,
        description: getApiErrorMessage(error),
      });
    },
  });

  const logoutAllMutation = useMutation({
    mutationFn: async () => {
      toastIdRef.current = toast.loading("Signing out all devices...", {
        description: "Please wait...",
      });
      const { data } = await axios.post<LogoutAllResponse>("/api/auth/logout-all");
      return data;
    },
    onSuccess: () => {
      queryClient.clear();
      toast.success("Success!", {
        id: toastIdRef.current,
        description: "Signed out from all devices.",
      });
      router.push("/login");
      router.refresh();
    },
    onError: (error: unknown) => {
      toast.error("Error!", {
        id: toastIdRef.current,
        description: getApiErrorMessage(error, "Could not sign out all devices"),
      });
    },
  });

  const activeSessionCount = currentUser.active_sessions ?? 1;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h2 className="text-xl font-semibold tracking-tight">Profile &amp; Security</h2>
        <p className="text-sm text-muted-foreground">
          Manage your account identity, appearance preferences, password, and active sessions.
        </p>
      </div>

      {/* Profile Hero Card */}
      <Card className="overflow-hidden">
        <CardContent className="p-6">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-center gap-4">
              <Avatar className="h-16 w-16 shrink-0 ring-2 ring-indigo-500/30">
                <AvatarFallback className="bg-gradient-to-br from-indigo-600 to-violet-600 text-lg font-semibold text-white">
                  {getInitials(currentUser.full_name)}
                </AvatarFallback>
              </Avatar>
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="truncate text-lg font-semibold">{currentUser.full_name}</h3>
                  <Badge variant={currentUser.is_active ? "success" : "destructive"}>
                    {currentUser.is_active ? "Active" : "Inactive"}
                  </Badge>
                  {currentUser.roles.map((role) => (
                    <Badge
                      key={role}
                      variant={isAdmin ? "default" : "secondary"}
                      className="capitalize"
                    >
                      {role}
                    </Badge>
                  ))}
                </div>
                <p className="truncate text-sm text-muted-foreground">{currentUser.email}</p>
              </div>
            </div>
          </div>

          <div className="mt-5 grid gap-4 border-t border-border/60 pt-4 text-xs sm:grid-cols-3">
            <div>
              <p className="text-muted-foreground">Workspace</p>
              <p className="mt-1 font-mono font-medium text-foreground">
                {currentUser.tenant_id}
              </p>
            </div>
            <div>
              <p className="text-muted-foreground">Access Groups</p>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {(currentUser.groups ?? []).length > 0 ? (
                  currentUser.groups.map((grp) => (
                    <Badge key={grp} variant="outline" className="text-[10px]">
                      {grp}
                    </Badge>
                  ))
                ) : (
                  <span className="font-medium text-foreground">—</span>
                )}
              </div>
            </div>
            <div>
              <p className="text-muted-foreground">Member Since</p>
              <p className="mt-1 font-medium text-foreground">
                {formatDateTime(currentUser.created_at)}
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Balanced 2-Column Layout */}
      <div className="grid items-start gap-6 lg:grid-cols-12">
        {/* Left Column */}
        <div className="space-y-6 lg:col-span-5">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <UserCheck className="h-4 w-4 text-indigo-500" />
                Personal Information
              </CardTitle>
              <CardDescription>
                Update how your display name appears across the workspace
              </CardDescription>
            </CardHeader>
            <Form {...profileForm}>
              <form
                onSubmit={profileForm.handleSubmit((values) =>
                  updateProfileMutation.mutate(values),
                )}
              >
                <CardContent className="space-y-4">
                  <FormField
                    control={profileForm.control}
                    name="full_name"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>
                          Full Name <span className="text-destructive">*</span>
                        </FormLabel>
                        <FormControl>
                          <Input placeholder="Your full name" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <div className="space-y-1.5">
                    <label
                      htmlFor="profile-email-readonly"
                      className="text-sm font-medium leading-none"
                    >
                      Email Address
                    </label>
                    <Input
                      id="profile-email-readonly"
                      value={currentUser.email}
                      disabled
                      className="bg-muted/40"
                    />
                    <p className="text-[11px] text-muted-foreground">
                      Email is managed by your workspace identity.
                    </p>
                  </div>
                </CardContent>
                <CardFooter>
                  <Button
                    type="submit"
                    variant="gradient"
                    disabled={updateProfileMutation.isPending || !isNameChanged}
                  >
                    {updateProfileMutation.isPending ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Saving...
                      </>
                    ) : (
                      "Save Name"
                    )}
                  </Button>
                </CardFooter>
              </form>
            </Form>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Palette className="h-4 w-4 text-indigo-500" />
                Appearance
              </CardTitle>
              <CardDescription>Choose your preferred interface theme</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-3 gap-2">
                {THEME_OPTIONS.map(({ value, label, icon: Icon }) => {
                  const active = mounted && theme === value;
                  return (
                    <Button
                      key={value}
                      type="button"
                      variant={active ? "default" : "outline"}
                      size="sm"
                      onClick={() => setTheme(value)}
                      className={cn(
                        "gap-1.5",
                        active && "border-indigo-500/40 bg-indigo-600 text-white hover:bg-indigo-600/90",
                      )}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {label}
                    </Button>
                  );
                })}
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Right Column */}
        <div className="space-y-6 lg:col-span-7">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <KeyRound className="h-4 w-4 text-indigo-500" />
                Change Password
              </CardTitle>
              <CardDescription>
                Verify your current password before setting a new one
              </CardDescription>
            </CardHeader>
            <Form {...passwordForm}>
              <form
                onSubmit={passwordForm.handleSubmit((values) =>
                  updatePasswordMutation.mutate({
                    current_password: values.current_password,
                    new_password: values.new_password,
                  }),
                )}
              >
                <CardContent className="space-y-4">
                  <FormField
                    control={passwordForm.control}
                    name="current_password"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>
                          Current Password <span className="text-destructive">*</span>
                        </FormLabel>
                        <FormControl>
                          <div className="relative">
                            <Input
                              type={showCurrentPassword ? "text" : "password"}
                              autoComplete="current-password"
                              className="pr-10"
                              {...field}
                            />
                            <button
                              type="button"
                              aria-label={
                                showCurrentPassword
                                  ? "Hide current password"
                                  : "Show current password"
                              }
                              onClick={() => setShowCurrentPassword((prev) => !prev)}
                              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                            >
                              {showCurrentPassword ? (
                                <EyeOff className="h-4 w-4" />
                              ) : (
                                <Eye className="h-4 w-4" />
                              )}
                            </button>
                          </div>
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={passwordForm.control}
                    name="new_password"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>
                          New Password <span className="text-destructive">*</span>
                        </FormLabel>
                        <FormControl>
                          <div className="relative">
                            <Input
                              type={showNewPassword ? "text" : "password"}
                              autoComplete="new-password"
                              className="pr-10"
                              {...field}
                            />
                            <button
                              type="button"
                              aria-label={
                                showNewPassword ? "Hide new password" : "Show new password"
                              }
                              onClick={() => setShowNewPassword((prev) => !prev)}
                              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                            >
                              {showNewPassword ? (
                                <EyeOff className="h-4 w-4" />
                              ) : (
                                <Eye className="h-4 w-4" />
                              )}
                            </button>
                          </div>
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  {/* Live Password Strength Checklist */}
                  <div className="grid gap-1.5 rounded-lg border border-border/60 bg-muted/20 p-3 sm:grid-cols-2">
                    {passwordChecks.map((rule) => (
                      <div
                        key={rule.label}
                        className={cn(
                          "flex items-center gap-1.5 text-xs transition-colors",
                          rule.met
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-muted-foreground",
                        )}
                      >
                        {rule.met ? (
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                        ) : (
                          <Circle className="h-3.5 w-3.5 shrink-0 opacity-60" />
                        )}
                        <span>{rule.label}</span>
                      </div>
                    ))}
                  </div>

                  <FormField
                    control={passwordForm.control}
                    name="confirm_new_password"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>
                          Confirm New Password <span className="text-destructive">*</span>
                        </FormLabel>
                        <FormControl>
                          <div className="relative">
                            <Input
                              type={showConfirmPassword ? "text" : "password"}
                              autoComplete="new-password"
                              className="pr-10"
                              {...field}
                            />
                            <button
                              type="button"
                              aria-label={
                                showConfirmPassword
                                  ? "Hide confirm password"
                                  : "Show confirm password"
                              }
                              onClick={() => setShowConfirmPassword((prev) => !prev)}
                              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                            >
                              {showConfirmPassword ? (
                                <EyeOff className="h-4 w-4" />
                              ) : (
                                <Eye className="h-4 w-4" />
                              )}
                            </button>
                          </div>
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </CardContent>
                <CardFooter>
                  <Button
                    type="submit"
                    variant="gradient"
                    disabled={updatePasswordMutation.isPending}
                  >
                    {updatePasswordMutation.isPending ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Updating...
                      </>
                    ) : (
                      "Update Password"
                    )}
                  </Button>
                </CardFooter>
              </form>
            </Form>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-start justify-between gap-3">
              <div>
                <CardTitle className="flex items-center gap-2 text-base">
                  <ShieldCheck className="h-4 w-4 text-indigo-500" />
                  Sessions &amp; Security
                </CardTitle>
                <CardDescription>
                  Manage active refresh sessions across browsers and devices
                </CardDescription>
              </div>
              <Badge variant="outline" className="shrink-0">
                {activeSessionCount} active {activeSessionCount === 1 ? "session" : "sessions"}
              </Badge>
            </CardHeader>
            <CardContent>
              <p className="text-xs leading-relaxed text-muted-foreground">
                Updating your password automatically signs out all other devices. Use{" "}
                <span className="font-medium text-foreground">Sign Out All Devices</span> if
                you want to revoke every active session immediately, including this browser.
              </p>
            </CardContent>
            <CardFooter>
              <Button
                type="button"
                variant="destructive"
                disabled={logoutAllMutation.isPending}
                onClick={() => logoutAllMutation.mutate()}
              >
                {logoutAllMutation.isPending ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Signing out...
                  </>
                ) : (
                  <>
                    <LogOut className="h-4 w-4" />
                    Sign Out All Devices
                  </>
                )}
              </Button>
            </CardFooter>
          </Card>
        </div>
      </div>
    </div>
  );
};

export default ProfileSettings;
