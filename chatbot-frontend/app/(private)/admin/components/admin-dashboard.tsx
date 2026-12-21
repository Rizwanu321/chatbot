"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";

import { zodResolver } from "@hookform/resolvers/zod";
import {
  type QueryFunctionContext,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  FileText,
  Loader2,
  Mail,
  RefreshCw,
  Send,
  Server,
  ShieldAlert,
  ThumbsUp,
  Users,
} from "lucide-react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";

import { Badge } from "@components/ui/badge";
import { Button } from "@components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@components/ui/card";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormMessage,
} from "@components/ui/form";
import { Input } from "@components/ui/input";
import { Skeleton } from "@components/ui/skeleton";
import { type SendTestEmailInput, SendTestEmailSchema } from "@schemas/admin";
import {
  AUDIT_ACTION_LABELS,
  DOCUMENT_STATUS_META,
  FEEDBACK_RATING_META,
  GUARDRAIL_ACTION_LABELS,
  GUARDRAIL_MODE_LABELS,
} from "@data";
import { getApiErrorMessage } from "@lib/api-error";
import { cn, formatDateTime, formatRelativeDate } from "@lib/utils";
import axios from "@config/axios";

type MetricsQueryKey = ["admin-metrics"];
type GuardrailsQueryKey = ["admin-guardrails"];

function formatAuditAction(action: string): string {
  if (AUDIT_ACTION_LABELS[action]) return AUDIT_ACTION_LABELS[action];
  return action
    .split("_")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function getAuditBadgeVariant(
  action: string,
): "default" | "secondary" | "destructive" | "outline" | "success" | "warning" {
  if (action.includes("blocked") || action.includes("failed") || action.includes("rejected")) {
    return "destructive";
  }
  if (action.includes("requested")) return "warning";
  if (action.includes("approved") || action.includes("ready") || action.includes("sent")) {
    return "success";
  }
  return "secondary";
}

const fetchMetricsClient = async ({
  signal,
}: QueryFunctionContext<MetricsQueryKey>): Promise<AdminMetricsResponse> => {
  const { data } = await axios.get<AdminMetricsResponse>("/api/admin/metrics", { signal });
  return data;
};

const fetchGuardrailsClient = async ({
  signal,
}: QueryFunctionContext<GuardrailsQueryKey>): Promise<AdminGuardrailsResponse> => {
  const { data } = await axios.get<AdminGuardrailsResponse>("/api/admin/guardrails", {
    signal,
  });
  return data;
};

type AdminDashboardProps = {
  initialMetrics: AdminMetricsResponse | null;
  initialGuardrails: AdminGuardrailsResponse | null;
  defaultTestEmail?: string;
};

const AdminDashboard = ({
  initialMetrics,
  initialGuardrails,
  defaultTestEmail = "",
}: AdminDashboardProps) => {
  const queryClient = useQueryClient();
  const toastIdRef = useRef<string | number | undefined>(undefined);
  const [lastEmailResult, setLastEmailResult] = useState<AdminTestEmailResponse | null>(null);

  const testEmailForm = useForm<SendTestEmailInput>({
    resolver: zodResolver(SendTestEmailSchema),
    mode: "onTouched",
    defaultValues: { to: defaultTestEmail },
  });

  const metricsQuery = useQuery<
    AdminMetricsResponse,
    Error,
    AdminMetricsResponse,
    MetricsQueryKey
  >({
    queryKey: ["admin-metrics"],
    queryFn: fetchMetricsClient,
    initialData: initialMetrics ?? undefined,
    retry: 0,
  });

  const guardrailsQuery = useQuery<
    AdminGuardrailsResponse,
    Error,
    AdminGuardrailsResponse,
    GuardrailsQueryKey
  >({
    queryKey: ["admin-guardrails"],
    queryFn: fetchGuardrailsClient,
    initialData: initialGuardrails ?? undefined,
    retry: 0,
  });

  useEffect(() => {
    if (metricsQuery.isError && metricsQuery.error) {
      toast.error(getApiErrorMessage(metricsQuery.error, "Failed to load admin metrics"));
    }
  }, [metricsQuery.isError, metricsQuery.error]);

  useEffect(() => {
    if (guardrailsQuery.isError && guardrailsQuery.error) {
      toast.error(
        getApiErrorMessage(guardrailsQuery.error, "Failed to load guardrail metrics"),
      );
    }
  }, [guardrailsQuery.isError, guardrailsQuery.error]);

  const testEmailMutation = useMutation({
    mutationFn: async (values: SendTestEmailInput) => {
      toastIdRef.current = toast.loading("Sending test email...", {
        description: "Please wait...",
      });
      const { data } = await axios.post<AdminTestEmailResponse>("/api/admin/email/test", {
        to: values.to,
      });
      return data;
    },
    onSuccess: (res) => {
      setLastEmailResult(res);
      queryClient.invalidateQueries({ queryKey: ["admin-metrics"] });
      toast.success("Success!", {
        id: toastIdRef.current,
        description: res.simulated
          ? `Simulated test email logged for ${res.to} (console mode).`
          : `Test email sent to ${res.to} via ${res.provider.toUpperCase()}.`,
      });
    },
    onError: (error: unknown) => {
      setLastEmailResult(null);
      toast.error("Error!", {
        id: toastIdRef.current,
        description: getApiErrorMessage(error, "Failed to send test email"),
      });
    },
  });

  const docs = metricsQuery.data?.documents ?? [];
  const feedback = metricsQuery.data?.feedback ?? [];
  const summary = metricsQuery.data?.summary;
  const system = metricsQuery.data?.system;
  const recentAudit = metricsQuery.data?.recent_audit ?? [];
  const events = guardrailsQuery.data?.events ?? [];

  const totalDocs = docs.reduce((sum, item) => sum + item.total, 0);
  const readyDocs = docs.find((item) => item.status === "ready")?.total ?? 0;
  const failedDocs = docs.find((item) => item.status === "failed")?.total ?? 0;
  const totalFeedback = feedback.reduce((sum, item) => sum + item.total, 0);
  const totalGuardrailBlocks = events.reduce((sum, item) => sum + item.total, 0);

  const isRefreshing = metricsQuery.isFetching || guardrailsQuery.isFetching;
  const hasLoadError =
    (metricsQuery.isError && !metricsQuery.data) ||
    (guardrailsQuery.isError && !guardrailsQuery.data);

  const guardrailModeRaw = guardrailsQuery.data?.mode ?? "deterministic_demo";
  const guardrailModeLabel =
    GUARDRAIL_MODE_LABELS[guardrailModeRaw] ?? formatAuditAction(guardrailModeRaw);

  const handleRefresh = () => {
    void metricsQuery.refetch();
    void guardrailsQuery.refetch();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">Admin Console</h2>
          <p className="text-sm text-muted-foreground">
            Workspace telemetry, system configuration, email diagnostics, and audit activity.
          </p>
        </div>

        <Button
          type="button"
          variant="outline"
          disabled={isRefreshing}
          onClick={handleRefresh}
        >
          <RefreshCw className={cn("h-4 w-4", isRefreshing && "animate-spin")} />
          Refresh Telemetry
        </Button>
      </div>

      {hasLoadError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>Some admin telemetry could not be loaded.</span>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={handleRefresh}>
            Retry
          </Button>
        </div>
      )}

      {/* KPI Overview Row */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Documents
            </CardTitle>
            <FileText className="h-4 w-4 text-indigo-500" />
          </CardHeader>
          <CardContent>
            {metricsQuery.isLoading ? (
              <Skeleton className="h-8 w-20" />
            ) : (
              <>
                <p className="text-3xl font-bold">{totalDocs}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {readyDocs} ready &middot; {summary?.total_chunks ?? 0} chunks
                  {failedDocs > 0 ? ` · ${failedDocs} failed` : ""}
                </p>
              </>
            )}
          </CardContent>
        </Card>

        <Link href="/users" className="group block">
          <Card className="h-full transition-colors group-hover:border-indigo-500/40">
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">
                Users &amp; Chats
              </CardTitle>
              <Users className="h-4 w-4 text-sky-500" />
            </CardHeader>
            <CardContent>
              {metricsQuery.isLoading ? (
                <Skeleton className="h-8 w-20" />
              ) : (
                <>
                  <p className="text-3xl font-bold">{summary?.active_users ?? 0}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {summary?.total_conversations ?? 0} chats &middot;{" "}
                    {summary?.total_messages ?? 0} msgs
                  </p>
                  <p className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-indigo-600 group-hover:underline dark:text-indigo-400">
                    Manage users
                    <ArrowRight className="h-3 w-3" />
                  </p>
                </>
              )}
            </CardContent>
          </Card>
        </Link>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Feedback
            </CardTitle>
            <ThumbsUp className="h-4 w-4 text-emerald-500" />
          </CardHeader>
          <CardContent>
            {metricsQuery.isLoading ? (
              <Skeleton className="h-8 w-20" />
            ) : (
              <>
                <p className="text-3xl font-bold">{totalFeedback}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {summary?.satisfaction_rate !== null &&
                  summary?.satisfaction_rate !== undefined
                    ? `${summary.satisfaction_rate}% positive rating`
                    : "No ratings yet"}
                </p>
              </>
            )}
          </CardContent>
        </Card>

        <Link href="/approvals" className="group block">
          <Card className="h-full transition-colors group-hover:border-indigo-500/40">
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">
                Pending Approvals
              </CardTitle>
              <Clock className="h-4 w-4 text-amber-500" />
            </CardHeader>
            <CardContent>
              {metricsQuery.isLoading ? (
                <Skeleton className="h-8 w-20" />
              ) : (
                <>
                  <p className="text-3xl font-bold">{summary?.pending_approvals ?? 0}</p>
                  <p className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-indigo-600 group-hover:underline dark:text-indigo-400">
                    Review queue
                    <ArrowRight className="h-3 w-3" />
                  </p>
                </>
              )}
            </CardContent>
          </Card>
        </Link>

        <Link href="/guardrails" className="group block">
          <Card className="h-full transition-colors group-hover:border-indigo-500/40">
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">
                Guardrail Blocks
              </CardTitle>
              <ShieldAlert className="h-4 w-4 text-rose-500" />
            </CardHeader>
            <CardContent>
              {guardrailsQuery.isLoading ? (
                <Skeleton className="h-8 w-20" />
              ) : (
                <>
                  <p className="text-3xl font-bold">{totalGuardrailBlocks}</p>
                  <p className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-indigo-600 group-hover:underline dark:text-indigo-400">
                    View audit log
                    <ArrowRight className="h-3 w-3" />
                  </p>
                </>
              )}
            </CardContent>
          </Card>
        </Link>
      </div>

      {/* Breakdown Row */}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Documents by Status</CardTitle>
            <CardDescription>Ingestion pipeline distribution</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {metricsQuery.isLoading ? (
              <div className="space-y-2">
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
              </div>
            ) : docs.length === 0 ? (
              <p className="text-xs text-muted-foreground">No document records yet.</p>
            ) : (
              docs.map((item) => {
                const statusKey = (item.status ?? "unknown") as DocumentStatus;
                const meta = DOCUMENT_STATUS_META[statusKey];
                const pct = totalDocs > 0 ? Math.round((item.total / totalDocs) * 100) : 0;
                return (
                  <div
                    key={item.status ?? "unknown"}
                    className="space-y-1.5 rounded-lg border border-border/60 bg-muted/20 p-3 text-sm"
                  >
                    <div className="flex items-center justify-between">
                      <Badge variant={meta?.tone ?? "outline"} className="capitalize">
                        {meta?.label ?? item.status ?? "unknown"}
                      </Badge>
                      <span className="font-mono text-xs font-semibold">
                        {item.total} ({pct}%)
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full rounded-full bg-indigo-500 transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Feedback Breakdown</CardTitle>
            <CardDescription>
              {summary?.satisfaction_rate !== null &&
              summary?.satisfaction_rate !== undefined
                ? `${summary.satisfaction_rate}% positive satisfaction`
                : "Ratings across workspace"}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {metricsQuery.isLoading ? (
              <div className="space-y-2">
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
              </div>
            ) : feedback.length === 0 ? (
              <p className="text-xs text-muted-foreground">No feedback entries yet.</p>
            ) : (
              feedback.map((item) => {
                const ratingKey: 1 | 0 | -1 =
                  item.rating === 1 ? 1 : item.rating === -1 ? -1 : 0;
                const ratingMeta = FEEDBACK_RATING_META[ratingKey];
                const label = ratingMeta.scoreLabel;
                const barColor = ratingMeta.barColor;
                const pct =
                  totalFeedback > 0 ? Math.round((item.total / totalFeedback) * 100) : 0;

                return (
                  <div
                    key={String(item.rating)}
                    className="space-y-1.5 rounded-lg border border-border/60 bg-muted/20 p-3 text-sm"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium">{label}</span>
                      <span className="font-mono text-xs font-semibold">
                        {item.total} ({pct}%)
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                      <div
                        className={cn("h-full rounded-full transition-all", barColor)}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-start justify-between gap-2">
            <div>
              <CardTitle className="text-base">Guardrail Events</CardTitle>
              <CardDescription className="mt-1 flex items-center gap-1.5">
                <Badge variant="outline" className="text-[10px]">
                  {guardrailModeLabel}
                </Badge>
              </CardDescription>
            </div>
            <Link
              href="/guardrails"
              className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-400"
            >
              Inspect
              <ArrowRight className="h-3 w-3" />
            </Link>
          </CardHeader>
          <CardContent className="space-y-3">
            {guardrailsQuery.isLoading ? (
              <div className="space-y-2">
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
              </div>
            ) : events.length === 0 ? (
              <p className="text-xs text-muted-foreground">No guardrail blocks recorded.</p>
            ) : (
              events.map((evt) => (
                <div
                  key={evt.action}
                  className="flex items-center justify-between rounded-lg border border-border/60 bg-muted/20 px-3 py-2.5 text-sm"
                >
                  <span className="text-xs font-medium">
                    {GUARDRAIL_ACTION_LABELS[evt.action] ?? formatAuditAction(evt.action)}
                  </span>
                  <Badge variant="destructive">{evt.total}</Badge>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      {/* System Configuration & Email Diagnostics */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Server className="h-4 w-4 text-indigo-500" />
              System Configuration &amp; Health
            </CardTitle>
            <CardDescription>
              Active runtime models, embeddings, and governance flags
            </CardDescription>
          </CardHeader>
          <CardContent>
            {metricsQuery.isLoading ? (
              <div className="space-y-2">
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-8 w-full" />
              </div>
            ) : (
              <div className="divide-y divide-border/60 rounded-lg border border-border/60 bg-muted/15 text-xs">
                <div className="flex items-center justify-between px-3 py-2.5">
                  <span className="text-muted-foreground">Database</span>
                  <Badge variant={system?.db_healthy === false ? "destructive" : "success"}>
                    {system?.db_healthy === false ? "Unavailable" : "Healthy"}
                  </Badge>
                </div>
                <div className="flex items-center justify-between gap-4 px-3 py-2.5">
                  <span className="text-muted-foreground">Chat LLM</span>
                  <span className="truncate font-mono font-medium">
                    {system?.chat_model ?? "—"}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-4 px-3 py-2.5">
                  <span className="text-muted-foreground">Embeddings</span>
                  <span className="truncate font-mono font-medium">
                    {system ? `${system.embed_provider} · ${system.embed_model}` : "—"}
                  </span>
                </div>
                <div className="flex items-center justify-between px-3 py-2.5">
                  <span className="text-muted-foreground">HITL Approvals</span>
                  <Badge variant={system?.hitl_enabled ? "default" : "secondary"}>
                    {system?.hitl_enabled ? "Enabled" : "Disabled"}
                  </Badge>
                </div>
                <div className="flex items-center justify-between px-3 py-2.5">
                  <span className="text-muted-foreground">Email Provider</span>
                  <div className="flex items-center gap-1.5">
                    <Badge variant="outline" className="font-mono uppercase">
                      {system?.email_provider ?? "console"}
                    </Badge>
                    {system?.email_require_approval && (
                      <Badge variant="secondary" className="text-[10px]">
                        Approval Required
                      </Badge>
                    )}
                  </div>
                </div>
                <div className="flex items-center justify-between px-3 py-2.5">
                  <span className="text-muted-foreground">Web Search (Tavily)</span>
                  <Badge variant={system?.web_search_enabled ? "success" : "secondary"}>
                    {system?.web_search_enabled ? "Enabled" : "Not Configured"}
                  </Badge>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Mail className="h-4 w-4 text-indigo-500" />
              Email Delivery Test
            </CardTitle>
            <CardDescription>
              Verify outbound email delivery using the active{" "}
              <span className="font-mono font-medium">
                {system?.email_provider ?? "console"}
              </span>{" "}
              provider
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <Form {...testEmailForm}>
              <form
                noValidate
                className="flex flex-col gap-2 sm:flex-row sm:items-start"
                onSubmit={testEmailForm.handleSubmit((values) =>
                  testEmailMutation.mutate(values),
                )}
              >
                <FormField
                  control={testEmailForm.control}
                  name="to"
                  render={({ field }) => (
                    <FormItem className="flex-1">
                      <FormControl>
                        <Input
                          type="email"
                          placeholder="admin@example.com"
                          disabled={testEmailMutation.isPending}
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <Button
                  type="submit"
                  variant="gradient"
                  className="cursor-pointer"
                  disabled={testEmailMutation.isPending}
                >
                  {testEmailMutation.isPending ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Sending...
                    </>
                  ) : (
                    <>
                      <Send className="h-4 w-4" />
                      Send Test Email
                    </>
                  )}
                </Button>
              </form>
            </Form>

            {lastEmailResult && (
              <div className="flex items-start gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2.5 text-xs text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                <div className="space-y-0.5">
                  <p className="font-medium">
                    {lastEmailResult.simulated
                      ? `Simulated delivery to ${lastEmailResult.to}`
                      : `Delivered to ${lastEmailResult.to} via ${lastEmailResult.provider.toUpperCase()}`}
                  </p>
                  {lastEmailResult.simulated && (
                    <p className="opacity-85">
                      Running in console mode. Set <code className="font-mono">EMAIL_PROVIDER</code>{" "}
                      to <code className="font-mono">smtp</code>,{" "}
                      <code className="font-mono">ses</code>, or{" "}
                      <code className="font-mono">resend</code> for live delivery.
                    </p>
                  )}
                </div>
              </div>
            )}

            <p className="text-[11px] text-muted-foreground">
              Sends a diagnostic test message via <code className="font-mono">POST /api/admin/email/test</code>{" "}
              and records an audit event.
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Recent Audit Activity */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <Activity className="h-4 w-4 text-indigo-500" />
              Recent Audit Activity
            </CardTitle>
            <CardDescription>Latest 10 security and operational events</CardDescription>
          </div>
          <Badge variant="outline" className="font-mono text-[10px]">
            {recentAudit.length} events
          </Badge>
        </CardHeader>
        <CardContent>
          {metricsQuery.isLoading ? (
            <div className="space-y-2">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          ) : recentAudit.length === 0 ? (
            <p className="text-xs text-muted-foreground">No audit activity recorded yet.</p>
          ) : (
            <div className="divide-y divide-border/60 rounded-lg border border-border/60">
              {recentAudit.map((evt) => {
                const actorLabel = evt.user_name || evt.user_email || evt.actor;
                return (
                  <div
                    key={evt.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <Badge variant={getAuditBadgeVariant(evt.action)}>
                        {formatAuditAction(evt.action)}
                      </Badge>
                      <span className="truncate font-medium text-foreground">
                        {actorLabel}
                      </span>
                      {evt.user_name && evt.user_email && (
                        <span className="hidden truncate text-muted-foreground sm:inline">
                          ({evt.user_email})
                        </span>
                      )}
                    </div>
                    <span
                      title={formatDateTime(evt.created_at)}
                      className="shrink-0 text-[11px] text-muted-foreground"
                    >
                      {formatRelativeDate(evt.created_at) || formatDateTime(evt.created_at)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
};

export default AdminDashboard;
