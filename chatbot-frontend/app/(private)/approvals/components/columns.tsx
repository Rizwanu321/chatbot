"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { format } from "date-fns";
import { ArrowUpDown } from "lucide-react";

import { Badge } from "@components/ui/badge";
import { Button } from "@components/ui/button";
import { APPROVAL_STATUS_META, APPROVAL_TRIGGER_META } from "@data";

import Options from "./options";

export const createApprovalsColumns = (
  canModerate: boolean,
  isAdmin: boolean,
): ColumnDef<ApprovalItem>[] => {
  return [
    {
      accessorKey: "question",
      accessorFn: (row) => row?.question,
      header: ({ column }) => (
        <Button
          type="button"
          variant="ghost"
          onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
        >
          Request / Prompt
          <ArrowUpDown className="ml-2 h-4 w-4" />
        </Button>
      ),
      cell: ({ row }) => (
        <div className="ml-4 max-w-md space-y-0.5">
          <p className="truncate font-medium">{row.original.question}</p>
          {row.original.decision_note && (
            <p className="truncate text-xs text-muted-foreground">
              Note: {row.original.decision_note}
            </p>
          )}
        </div>
      ),
    },
    {
      accessorKey: "trigger_reason",
      accessorFn: (row) => row?.trigger_reason,
      header: ({ column }) => (
        <Button
          type="button"
          variant="ghost"
          onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
        >
          Trigger
          <ArrowUpDown className="ml-2 h-4 w-4" />
        </Button>
      ),
      cell: ({ row }) => {
        const reason = row.original.trigger_reason ?? "sensitive_action";
        const meta = APPROVAL_TRIGGER_META[reason];
        return (
          <div className="ml-4">
            <Badge variant="outline" className="text-[11px]">
              {meta?.label ?? reason}
            </Badge>
          </div>
        );
      },
    },
    {
      accessorKey: "status",
      accessorFn: (row) => row?.status,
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
        const meta = APPROVAL_STATUS_META[row.original.status];
        const variant =
          row.original.status === "approved"
            ? "success"
            : row.original.status === "pending"
              ? "warning"
              : "destructive";
        const deliveryFailed =
          row.original.status === "approved" &&
          row.original.action_payload?.type === "send_email" &&
          row.original.action_payload?.delivery_status === "failed";
        return (
          <div className="ml-4 flex flex-wrap items-center gap-1.5">
            <Badge variant={variant}>{meta.label}</Badge>
            {deliveryFailed && (
              <Badge variant="destructive" className="text-[10px]">
                Delivery Failed
              </Badge>
            )}
          </div>
        );
      },
    },
    {
      accessorKey: "requester",
      accessorFn: (row) => row?.requester_name ?? row?.requester_email ?? row?.requester,
      header: () => <span className="ml-4">Requester</span>,
      enableSorting: false,
      cell: ({ row }) => {
        const name = row.original.requester_name;
        const email = row.original.requester_email;
        if (name || email) {
          return (
            <div className="ml-4 max-w-[180px]">
              <p className="truncate text-xs font-medium">{name ?? email}</p>
              {name && email && (
                <p className="truncate text-[11px] text-muted-foreground">{email}</p>
              )}
            </div>
          );
        }
        return (
          <span className="ml-4 font-mono text-xs text-muted-foreground">
            {row.original.requester.slice(0, 8)}...
          </span>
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
          Requested
          <ArrowUpDown className="ml-2 h-4 w-4" />
        </Button>
      ),
      cell: ({ row }) => (
        <div className="ml-4 whitespace-nowrap text-sm text-muted-foreground">
          {row.original.created_at ? format(new Date(row.original.created_at), "PPP") : "—"}
        </div>
      ),
    },
    {
      id: "actions",
      header: "Actions",
      enableHiding: false,
      cell: ({ row }) => (
        <Options
          approval={row.original}
          canModerate={canModerate}
          isAdmin={isAdmin}
        />
      ),
    },
  ];
};
