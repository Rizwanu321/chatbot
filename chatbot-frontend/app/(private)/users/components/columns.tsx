"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { format } from "date-fns";
import { ArrowUpDown, Shield, ShieldCheck } from "lucide-react";

import { Avatar, AvatarFallback } from "@components/ui/avatar";
import { Badge } from "@components/ui/badge";
import { Button } from "@components/ui/button";
import { ROLES, USER_ROLE_META, USER_STATUS_META } from "@data";
import { formatRelativeDate, getInitials } from "@lib/utils";

import Options from "./options";

export const createUsersColumns = (
  session: AuthSession | null,
): ColumnDef<AdminUserItem>[] => {
  return [
    {
      accessorKey: "full_name",
      accessorFn: (row) => row?.full_name,
      header: ({ column }) => (
        <Button
          type="button"
          variant="ghost"
          onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
        >
          User
          <ArrowUpDown className="ml-2 h-4 w-4" />
        </Button>
      ),
      cell: ({ row }) => {
        const user = row.original;
        const isSelf = Boolean(session?.id && session.id === user.id);

        return (
          <div className="ml-4 flex max-w-[260px] items-center gap-3">
            <Avatar className="h-8 w-8 shrink-0">
              <AvatarFallback>{getInitials(user.full_name)}</AvatarFallback>
            </Avatar>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-sm font-medium">
                  {user.full_name}
                </span>
                {isSelf && (
                  <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
                    You
                  </Badge>
                )}
              </div>
              <p className="truncate text-xs text-muted-foreground">
                {user.email}
              </p>
            </div>
          </div>
        );
      },
    },
    {
      id: "role",
      header: () => <span className="ml-4">Role</span>,
      enableSorting: false,
      cell: ({ row }) => {
        const isAdmin = row.original.roles?.includes(ROLES.ADMIN) ?? false;
        const meta = isAdmin ? USER_ROLE_META.admin : USER_ROLE_META.user;

        return (
          <div className="ml-4">
            <Badge variant={meta.tone}>
              {isAdmin ? (
                <ShieldCheck className="h-3 w-3" />
              ) : (
                <Shield className="h-3 w-3" />
              )}
              {meta.label}
            </Badge>
          </div>
        );
      },
    },
    {
      accessorKey: "is_active",
      accessorFn: (row) => row?.is_active,
      header: ({ column }) => (
        <Button
          type="button"
          variant="ghost"
          onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
        >
          Status
          <ArrowUpDown className="ml-2 h-4 w-4" />
        </Button>
      ),
      cell: ({ row }) => {
        const meta = row.original.is_active
          ? USER_STATUS_META.active
          : USER_STATUS_META.inactive;

        return (
          <div className="ml-4">
            <Badge variant={meta.tone}>{meta.label}</Badge>
          </div>
        );
      },
    },
    {
      id: "activity",
      header: () => <span className="ml-4">Activity</span>,
      enableSorting: false,
      cell: ({ row }) => {
        const { document_count, conversation_count, active_sessions } =
          row.original;

        return (
          <div className="ml-4 flex flex-col text-xs">
            <span className="font-medium text-foreground">
              {document_count} {document_count === 1 ? "doc" : "docs"} &middot;{" "}
              {conversation_count}{" "}
              {conversation_count === 1 ? "chat" : "chats"}
            </span>
            <span className="text-muted-foreground">
              {active_sessions > 0
                ? `${active_sessions} active ${active_sessions === 1 ? "session" : "sessions"}`
                : "No active sessions"}
            </span>
          </div>
        );
      },
    },
    {
      accessorKey: "created_at",
      accessorFn: (row) => row?.created_at,
      header: ({ column }) => (
        <Button
          type="button"
          variant="ghost"
          onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
        >
          Joined
          <ArrowUpDown className="ml-2 h-4 w-4" />
        </Button>
      ),
      cell: ({ row }) => {
        const { created_at, last_login_at } = row.original;

        return (
          <div className="ml-4 flex flex-col whitespace-nowrap text-sm">
            <span className="text-muted-foreground">
              {created_at ? format(new Date(created_at), "PPP") : "—"}
            </span>
            {last_login_at && (
              <span className="text-[11px] text-muted-foreground/80">
                Last login {formatRelativeDate(last_login_at)}
              </span>
            )}
          </div>
        );
      },
    },
    {
      id: "actions",
      header: "Actions",
      enableHiding: false,
      cell: ({ row }) => <Options session={session} user={row.original} />,
    },
  ];
};
