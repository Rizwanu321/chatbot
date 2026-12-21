"use client";

import { CheckCircle2, CheckSquare, Clock, XCircle } from "lucide-react";

import { Card, CardContent, CardHeader, CardTitle } from "@components/ui/card";
import { Skeleton } from "@components/ui/skeleton";

type ApprovalsStatsProps = {
  summary?: ApprovalSummary;
  isLoading: boolean;
};

const ApprovalsStats = ({ summary, isLoading }: ApprovalsStatsProps) => {
  const cards = [
    {
      label: "Total Requests",
      value: String(summary?.total ?? 0),
      icon: CheckSquare,
      accent: "text-indigo-500",
    },
    {
      label: "Pending Review",
      value: String(summary?.pending ?? 0),
      icon: Clock,
      accent: "text-amber-500",
    },
    {
      label: "Approved",
      value: String(summary?.approved ?? 0),
      icon: CheckCircle2,
      accent: "text-emerald-500",
    },
    {
      label: "Rejected",
      value: String(summary?.rejected ?? 0),
      icon: XCircle,
      accent: "text-destructive",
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
                <Skeleton className="h-8 w-20" />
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

export default ApprovalsStats;
