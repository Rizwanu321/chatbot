"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";

import {
  type QueryFunctionContext,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  CheckSquare,
  FileText,
  LogOut,
  Menu,
  MessageSquare,
  MessageSquareHeart,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  User as UserIcon,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { Avatar, AvatarFallback } from "@components/ui/avatar";
import { Badge } from "@components/ui/badge";
import { Button } from "@components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@components/ui/dropdown-menu";
import { Separator } from "@components/ui/separator";
import { ThemeToggle } from "@components/common/theme-toggle";
import { ADMIN_ROLES, APP_NAME, NAV_ITEM_CONFIG } from "@data";
import { getApiErrorMessage } from "@lib/api-error";
import { cn, getInitials } from "@lib/utils";
import axios from "@config/axios";

type AppShellProps = {
  session: AuthSession;
  children: React.ReactNode;
};

type PendingApprovalsQueryKey = ["approvals-pending-count"];

const NAV_ICON_MAP = {
  chat: MessageSquare,
  documents: FileText,
  approvals: CheckSquare,
  feedback: MessageSquareHeart,
  admin: ShieldCheck,
  users: Users,
  guardrails: ShieldAlert,
  profile: UserIcon,
} as const;

const fetchPendingApprovalsCount = async ({
  signal,
}: QueryFunctionContext<PendingApprovalsQueryKey>): Promise<ApprovalsResponse> => {
  const params = new URLSearchParams({
    page: "0",
    size: "1",
    status: "pending",
  });
  const { data } = await axios.get<ApprovalsResponse>(
    `/api/approvals?${params.toString()}`,
    { signal },
  );
  return data;
};

export function AppShell({ session, children }: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [mobileOpen, setMobileOpen] = useState(false);
  const mainRef = useRef<HTMLElement | null>(null);
  const isFullHeightPage = pathname === "/chat" || pathname.startsWith("/chat/");

  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 });
  }, [pathname]);

  const isAdmin =
    ADMIN_ROLES.some((role: string) => session?.roles?.includes(role)) ?? false;
  const visibleItems = NAV_ITEM_CONFIG.filter(
    (item) => !("adminOnly" in item && item.adminOnly) || isAdmin,
  );
  const currentTitle =
    visibleItems.find((item) => pathname === item.href || pathname.startsWith(`${item.href}/`))
      ?.label ?? "Workspace";

  const { data: pendingApprovalsData } = useQuery<
    ApprovalsResponse,
    Error,
    ApprovalsResponse,
    PendingApprovalsQueryKey
  >({
    queryKey: ["approvals-pending-count"],
    queryFn: fetchPendingApprovalsCount,
    enabled: isAdmin,
    staleTime: 30_000,
    retry: 0,
  });
  const pendingApprovalCount =
    pendingApprovalsData?.summary?.pending ?? pendingApprovalsData?.total ?? 0;

  const logoutMutation = useMutation({
    mutationFn: () => axios.post("/api/auth/logout"),
    onSuccess: () => {
      queryClient.clear();
      toast.success("Signed out successfully.");
      router.push("/login");
      router.refresh();
    },
    onError: (error: unknown) => {
      toast.error(getApiErrorMessage(error));
    },
  });

  const navContent = (
    <div className="flex h-full flex-col">
      <div className="flex h-16 items-center gap-3 px-4">
        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 via-violet-600 to-fuchsia-600 text-white shadow-md shadow-indigo-500/25">
          <Sparkles className="h-5 w-5" />
        </div>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold tracking-tight">{APP_NAME}</p>
          <p className="truncate text-[11px] text-muted-foreground">{session.tenant_id}</p>
        </div>
      </div>

      <Separator />

      <nav className="min-h-0 flex-1 space-y-1 overflow-y-auto p-3">
        {visibleItems.map((item) => {
          const Icon = NAV_ICON_MAP[item.icon];
          const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setMobileOpen(false)}
              className={cn(
                "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                active
                  ? "bg-gradient-to-r from-indigo-600/15 to-violet-600/10 text-indigo-700 dark:text-indigo-300"
                  : "text-muted-foreground hover:bg-accent hover:text-foreground",
              )}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span className="flex-1">{item.label}</span>
              {item.href === "/approvals" && isAdmin && pendingApprovalCount > 0 && (
                <Badge variant="warning" className="px-1.5 py-0 text-[10px] leading-4">
                  {pendingApprovalCount}
                </Badge>
              )}
            </Link>
          );
        })}
      </nav>

      <Separator />

      <div className="p-3">
        <div className="flex items-center gap-3 rounded-lg border border-border/60 bg-muted/40 p-2.5">
          <Avatar className="h-8 w-8">
            <AvatarFallback>{getInitials(session.full_name)}</AvatarFallback>
          </Avatar>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-semibold">{session.full_name}</p>
            <p className="truncate text-[11px] text-muted-foreground">{session.email}</p>
          </div>
          <Badge variant={isAdmin ? "default" : "secondary"} className="text-[10px]">
            {isAdmin ? "Admin" : "Member"}
          </Badge>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex h-dvh overflow-hidden bg-background text-foreground">
      <aside className="hidden h-full w-64 shrink-0 border-r border-border/70 bg-card/50 lg:block">
        {navContent}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-sm"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 h-full w-72 border-r border-border bg-card shadow-xl">
            <button
              type="button"
              aria-label="Close navigation"
              onClick={() => setMobileOpen(false)}
              className="absolute right-3 top-4 rounded-md p-1.5 text-muted-foreground hover:bg-accent"
            >
              <X className="h-4 w-4" />
            </button>
            {navContent}
          </aside>
        </div>
      )}

      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <header className="z-30 flex h-16 shrink-0 items-center justify-between border-b border-border/70 bg-background/85 px-4 backdrop-blur-md sm:px-6">
          <div className="flex items-center gap-3">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="lg:hidden"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation"
            >
              <Menu className="h-5 w-5" />
            </Button>
            <div>
              <h1 className="text-base font-semibold tracking-tight sm:text-lg">
                {currentTitle}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <ThemeToggle />

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" className="cursor-pointer gap-2 px-2">
                  <Avatar className="h-7 w-7">
                    <AvatarFallback>{getInitials(session.full_name)}</AvatarFallback>
                  </Avatar>
                  <span className="hidden text-sm font-medium sm:inline">
                    {session.full_name}
                  </span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel className="font-normal">
                  <div className="flex flex-col space-y-1">
                    <p className="text-sm font-medium leading-none">{session.full_name}</p>
                    <p className="text-xs leading-none text-muted-foreground">
                      {session.email}
                    </p>
                  </div>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem asChild>
                  <Link href="/profile" className="flex cursor-pointer items-center gap-2">
                    <UserIcon className="h-4 w-4" />
                    <span>Profile & Security</span>
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={() => logoutMutation.mutate()}
                  disabled={logoutMutation.isPending}
                  className="cursor-pointer gap-2 text-destructive focus:text-destructive"
                >
                  <LogOut className="h-4 w-4" />
                  <span>{logoutMutation.isPending ? "Signing out..." : "Sign out"}</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        <main
          ref={mainRef}
          className={cn(
            "min-h-0 flex-1 p-4 sm:p-6",
            isFullHeightPage ? "flex flex-col overflow-hidden" : "overflow-y-auto",
          )}
        >
          {children}
        </main>
      </div>
    </div>
  );
}
