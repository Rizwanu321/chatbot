"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { format } from "date-fns";
import { ArrowUpDown, ShieldBan, ShieldCheck } from "lucide-react";

import { Badge } from "@components/ui/badge";
import { Button } from "@components/ui/button";
import { GUARDRAIL_REASON_META } from "@data";

import Options from "./options";

const columns: ColumnDef<GuardrailAuditItem>[] = [
  {
    accessorKey: "user_name",
    accessorFn: (row) => row?.user_name ?? row?.actor,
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
      const { user_name, user_email, actor } = row.original;
      return (
        <div className="ml-4 flex max-w-[210px] flex-col">
          <span className="truncate text-sm font-medium">
            {user_name || actor}
          </span>
          {user_email ? (
            <span className="truncate text-xs text-muted-foreground">
              {user_email}
            </span>
          ) : (
            <span className="truncate font-mono text-[11px] text-muted-foreground">
              {actor}
            </span>
          )}
        </div>
      );
    },
  },
  {
    accessorKey: "action",
    accessorFn: (row) => row?.action,
    header: ({ column }) => (
      <Button
        type="button"
        variant="ghost"
        onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
      >
        Type
        <ArrowUpDown className="ml-2 h-4 w-4" />
      </Button>
    ),
    cell: ({ row }) => {
      const isInput = row.original.action === "guardrail_input_blocked";
      return (
        <div className="ml-4">
          {isInput ? (
            <Badge variant="destructive">
              <ShieldBan className="h-3 w-3" />
              Input Blocked
            </Badge>
          ) : (
            <Badge variant="secondary">
              <ShieldCheck className="h-3 w-3" />
              Output Blocked
            </Badge>
          )}
        </div>
      );
    },
  },
  {
    accessorKey: "reason",
    accessorFn: (row) => row?.reason,
    header: ({ column }) => (
      <Button
        type="button"
        variant="ghost"
        onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
      >
        Rule / Reason
        <ArrowUpDown className="ml-2 h-4 w-4" />
      </Button>
    ),
    cell: ({ row }) => {
      const reason = row.original.reason;
      if (!reason) {
        return <span className="ml-4 text-xs text-muted-foreground">—</span>;
      }
      const meta = GUARDRAIL_REASON_META[reason];
      return (
        <div className="ml-4">
          <Badge variant={meta?.tone ?? "outline"}>
            {meta?.label ?? reason}
          </Badge>
        </div>
      );
    },
  },
  {
    accessorKey: "prompt",
    accessorFn: (row) => row?.prompt,
    header: () => <span className="ml-4">Blocked Prompt</span>,
    enableSorting: false,
    cell: ({ row }) => {
      const prompt = row.original.prompt;
      if (!prompt) {
        return (
          <span
            title="Logged before prompt auditing was enabled"
            className="ml-4 text-xs text-muted-foreground"
          >
            —
          </span>
        );
      }
      return (
        <p className="ml-4 max-w-[320px] truncate font-mono text-xs text-foreground/90">
          &ldquo;{prompt}&rdquo;
        </p>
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
        Timestamp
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
    cell: ({ row }) => <Options event={row.original} />,
  },
];

export default columns;
