"use client";

import { AlertTriangle, ShieldAlert, ShieldBan, ShieldCheck } from "lucide-react";

import { Card, CardContent, CardHeader, CardTitle } from "@components/ui/card";
import { Skeleton } from "@components/ui/skeleton";
import { GUARDRAIL_REASON_META } from "@data";

type GuardrailsStatsProps = {
  summary?: GuardrailAuditSummary;
  isLoading: boolean;
};

const GuardrailsStats = ({ summary, isLoading }: GuardrailsStatsProps) => {
  const topReasonLabel = summary?.top_reason
    ? GUARDRAIL_REASON_META[summary.top_reason]?.label ?? summary.top_reason
    : "—";

  const cards = [
    {
      label: "Total Blocked",
      value: String(summary?.total ?? 0),
      icon: ShieldAlert,
      accent: "text-indigo-500",
    },
    {
      label: "Input Guardrails",
      value: String(summary?.input_blocked ?? 0),
      icon: ShieldBan,
      accent: "text-destructive",
    },
    {
      label: "Output Guardrails",
      value: String(summary?.output_blocked ?? 0),
      icon: ShieldCheck,
      accent: "text-amber-500",
    },
    {
      label: "Top Triggered Rule",
      value: topReasonLabel,
      icon: AlertTriangle,
      accent: "text-violet-500",
    },
  ];

  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {cards.map((item) => {
        const Icon = item.icon;
        return (
          <Card key={item.label}>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                {item.label}
              </CardTitle>
              <Icon className={`h-4 w-4 ${item.accent}`} />
            </CardHeader>
            <CardContent>
              {isLoading ? (
                <Skeleton className="h-8 w-24" />
              ) : (
                <p className="truncate text-2xl font-bold tracking-tight">
                  {item.value}
                </p>
              )}
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
};

export default GuardrailsStats;
