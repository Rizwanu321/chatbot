"use client";

import { MessageSquareHeart, Percent, ThumbsDown, ThumbsUp } from "lucide-react";

import { Card, CardContent, CardHeader, CardTitle } from "@components/ui/card";
import { Skeleton } from "@components/ui/skeleton";

type FeedbackStatsProps = {
  summary?: FeedbackSummary;
  isLoading: boolean;
};

const FeedbackStats = ({ summary, isLoading }: FeedbackStatsProps) => {
  const cards = [
    {
      label: "Total Feedback",
      value: String(summary?.total ?? 0),
      icon: MessageSquareHeart,
      accent: "text-indigo-500",
    },
    {
      label: "Positive",
      value: String(summary?.positive ?? 0),
      icon: ThumbsUp,
      accent: "text-emerald-500",
    },
    {
      label: "Negative",
      value: String(summary?.negative ?? 0),
      icon: ThumbsDown,
      accent: "text-destructive",
    },
    {
      label: "Satisfaction Rate",
      value:
        summary?.satisfaction_rate !== null && summary?.satisfaction_rate !== undefined
          ? `${summary.satisfaction_rate}%`
          : "—",
      icon: Percent,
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
                <Skeleton className="h-8 w-16" />
              ) : (
                <p className="text-2xl font-bold tracking-tight">{item.value}</p>
              )}
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
};

export default FeedbackStats;
