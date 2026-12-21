"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { format } from "date-fns";
import { ArrowUpDown, FileText } from "lucide-react";

import { Badge } from "@components/ui/badge";
import { Button } from "@components/ui/button";
import { DOCUMENT_STATUS_META } from "@data";

import Options from "./options";

const columns: ColumnDef<DocumentItem>[] = [
  {
    accessorKey: "title",
    accessorFn: (row) => row?.title,
    header: ({ column }) => (
      <Button
        type="button"
        variant="ghost"
        onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
      >
        Title
        <ArrowUpDown className="ml-2 h-4 w-4" />
      </Button>
    ),
    cell: ({ row }) => (
      <div className="ml-4 flex items-center gap-2.5">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
          <FileText className="h-4 w-4" />
        </div>
        <span className="max-w-[260px] truncate font-medium">{row.original.title}</span>
      </div>
    ),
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
      const meta = DOCUMENT_STATUS_META[row.original.status] ?? {
        label: row.original.status,
        tone: "secondary" as const,
      };
      const variant =
        row.original.status === "ready"
          ? "success"
          : row.original.status === "processing" || row.original.status === "pending"
            ? "warning"
            : meta.tone;
      return (
        <div className="ml-4">
          <Badge variant={variant}>
            {(row.original.status === "processing" || row.original.status === "pending") && (
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current" />
            )}
            {meta.label}
          </Badge>
        </div>
      );
    },
  },
  {
    accessorKey: "chunk_count",
    accessorFn: (row) => row?.chunk_count,
    header: ({ column }) => (
      <Button
        type="button"
        variant="ghost"
        onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
      >
        Chunks
        <ArrowUpDown className="ml-2 h-4 w-4" />
      </Button>
    ),
    cell: ({ row }) => (
      <div className="ml-4 font-mono text-xs text-muted-foreground">
        {row.original.chunk_count ?? 0}
      </div>
    ),
  },
  {
    accessorKey: "current_version",
    accessorFn: (row) => row?.current_version,
    header: () => <span className="ml-4">Version</span>,
    enableSorting: false,
    cell: ({ row }) => (
      <div className="ml-4">
        <Badge variant="outline" className="font-mono text-[11px]">
          v{row.original.current_version}
        </Badge>
      </div>
    ),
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
        Uploaded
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
    cell: ({ row }) => <Options document={row.original} />,
  },
];

export default columns;
