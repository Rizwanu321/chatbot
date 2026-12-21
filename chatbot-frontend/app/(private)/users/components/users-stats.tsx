"use client";

import { ShieldCheck, UserCheck, Users, UserX } from "lucide-react";

import { Card, CardContent, CardHeader, CardTitle } from "@components/ui/card";
import { Skeleton } from "@components/ui/skeleton";

type UsersStatsProps = {
  summary?: AdminUsersSummary;
  isLoading: boolean;
};

const UsersStats = ({ summary, isLoading }: UsersStatsProps) => {
  const cards = [
    {
      label: "Total Users",
      value: String(summary?.total ?? 0),
      icon: Users,
      accent: "text-indigo-500",
    },
    {
      label: "Active Users",
      value: String(summary?.active ?? 0),
      icon: UserCheck,
      accent: "text-emerald-500",
    },
    {
      label: "Administrators",
      value: String(summary?.admins ?? 0),
      icon: ShieldCheck,
      accent: "text-violet-500",
    },
    {
      label: "Inactive Users",
      value: String(summary?.inactive ?? 0),
      icon: UserX,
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

export default UsersStats;
