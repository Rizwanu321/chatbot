"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { format } from "date-fns";
import {
  ArrowUpDown,
  FileText,
  MessageSquare,
  Minus,
  ThumbsDown,
  ThumbsUp,
} from "lucide-react";

import { Badge } from "@components/ui/badge";
import { Button } from "@components/ui/button";
import { FEEDBACK_RATING_META } from "@data";

import Options from "./options";

const columns: ColumnDef<FeedbackItem>[] = [
  {
    accessorKey: "rating",
    accessorFn: (row) => row?.rating,
    header: ({ column }) => (
      <Button
        type="button"
        variant="ghost"
        onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
      >
        Rating
        <ArrowUpDown className="ml-2 h-4 w-4" />
      </Button>
    ),
    cell: ({ row }) => {
      const r = row.original.rating;
      const ratingKey: 1 | 0 | -1 = r === 1 ? 1 : r === -1 ? -1 : 0;
      const meta = FEEDBACK_RATING_META[ratingKey];
      const Icon = r === 1 ? ThumbsUp : r === -1 ? ThumbsDown : Minus;
      return (
        <div className="ml-4">
          <Badge variant={meta.tone}>
            <Icon className="h-3 w-3" />
            {meta.label}
          </Badge>
        </div>
      );
    },
  },
  {
    id: "context",
    header: () => <span className="ml-4">Context</span>,
    enableSorting: false,
    cell: ({ row }) => {
      const { document_title, conversation_title } = row.original;
      if (!document_title && !conversation_title) {
        return (
          <div className="ml-4">
            <Badge variant="outline" className="text-[11px] text-muted-foreground">
              General
            </Badge>
          </div>
        );
      }
      return (
        <div className="ml-4 flex max-w-[240px] flex-col gap-1">
          {document_title && (
            <span className="inline-flex items-center gap-1 truncate text-xs font-medium text-indigo-700 dark:text-indigo-300">
              <FileText className="h-3 w-3 shrink-0" />
              <span className="truncate">{document_title}</span>
            </span>
          )}
          {conversation_title && (
            <span className="inline-flex items-center gap-1 truncate text-[11px] text-muted-foreground">
              <MessageSquare className="h-3 w-3 shrink-0" />
              <span className="truncate">{conversation_title}</span>
            </span>
          )}
        </div>
      );
    },
  },
  {
    accessorKey: "note",
    accessorFn: (row) => row?.note,
    header: () => <span className="ml-4">Note</span>,
    enableSorting: false,
    cell: ({ row }) => (
      <p className="ml-4 max-w-md truncate text-sm">
        {row.original.note || <span className="text-muted-foreground">No note</span>}
      </p>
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
        Submitted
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
    cell: ({ row }) => <Options feedback={row.original} />,
  },
];

export default columns;
