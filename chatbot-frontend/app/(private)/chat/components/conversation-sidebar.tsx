"use client";

import { type RefObject, useMemo, useState } from "react";

import {
  MessageSquare,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";

import { Badge } from "@components/ui/badge";
import { Button } from "@components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@components/ui/dropdown-menu";
import { Input } from "@components/ui/input";
import { Skeleton } from "@components/ui/skeleton";
import { cn, formatRelativeDate } from "@lib/utils";

type ConversationSidebarProps = {
  conversations: ConversationItem[];
  activeId: string | null;
  search: string;
  isLoading: boolean;
  variant?: "panel" | "drawer";
  totalCount?: number;
  searchInputRef?: RefObject<HTMLInputElement | null>;
  onClose?: () => void;
  onSearchChange: (value: string) => void;
  onSelect: (id: string) => void;
  onNewChat: () => void;
  onRename: (conversation: ConversationItem) => void;
  onDelete: (conversation: ConversationItem) => void;
};

type DateGroupLabel = "Today" | "Yesterday" | "Previous 7 Days" | "Older";

function groupConversationsByDate(
  items: ConversationItem[],
): { label: DateGroupLabel; items: ConversationItem[] }[] {
  const now = new Date();
  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
  ).getTime();
  const startOfYesterday = startOfToday - 86_400_000;
  const startOfWeek = startOfToday - 7 * 86_400_000;

  const buckets: Record<DateGroupLabel, ConversationItem[]> = {
    Today: [],
    Yesterday: [],
    "Previous 7 Days": [],
    Older: [],
  };

  for (const item of items) {
    const ts = new Date(item.updated_at).getTime();
    if (Number.isNaN(ts) || ts >= startOfToday) {
      buckets.Today.push(item);
    } else if (ts >= startOfYesterday) {
      buckets.Yesterday.push(item);
    } else if (ts >= startOfWeek) {
      buckets["Previous 7 Days"].push(item);
    } else {
      buckets.Older.push(item);
    }
  }

  const order: DateGroupLabel[] = [
    "Today",
    "Yesterday",
    "Previous 7 Days",
    "Older",
  ];
  return order
    .filter((label) => buckets[label].length > 0)
    .map((label) => ({ label, items: buckets[label] }));
}

const ConversationSidebar = ({
  conversations,
  activeId,
  search,
  isLoading,
  variant = "panel",
  totalCount,
  searchInputRef,
  onClose,
  onSearchChange,
  onSelect,
  onNewChat,
  onRename,
  onDelete,
}: ConversationSidebarProps) => {
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);
  const grouped = useMemo(
    () => groupConversationsByDate(conversations),
    [conversations],
  );
  const isDrawer = variant === "drawer";
  const count = totalCount ?? conversations.length;

  return (
    <div
      className={cn(
        "relative flex h-full flex-col overflow-hidden",
        isDrawer
          ? "bg-background"
          : "rounded-xl border border-border/70 bg-card/60",
      )}
    >
      {isDrawer && (
        <div className="flex items-center justify-between border-b border-border/60 px-4 py-3">
          <div className="flex items-center gap-2">
            <span className="text-sm font-semibold tracking-tight">
              Conversations
            </span>
            <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">
              {count}
            </Badge>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-9 w-9 cursor-pointer"
            aria-label="Close conversations"
            onClick={onClose}
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      )}

      <div className="space-y-2.5 border-b border-border/60 p-3">
        <Button
          type="button"
          variant="gradient"
          className="h-10 w-full cursor-pointer xl:h-9"
          onClick={onNewChat}
        >
          <Plus className="h-4 w-4" />
          New Chat
        </Button>

        <Input
          ref={searchInputRef}
          startContent={<Search className="h-4 w-4" />}
          endContent={
            search ? (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => onSearchChange("")}
                className="rounded-md p-1 text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : (
              <kbd className="hidden rounded border border-border/80 bg-muted px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted-foreground xl:inline-flex">
                ⌘K
              </kbd>
            )
          }
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="Search chats & messages..."
          className="h-10 text-base sm:text-sm xl:h-9 xl:text-xs"
        />
      </div>

      <div className="relative min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-2">
        {isLoading ? (
          <div className="space-y-2 p-1">
            {Array.from({ length: 5 }).map((_, idx) => (
              <Skeleton key={idx} className="h-12 w-full rounded-lg" />
            ))}
          </div>
        ) : conversations.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-3 py-10 text-center">
            <MessageSquare className="mb-2 h-6 w-6 text-muted-foreground/60" />
            <p className="text-xs font-medium text-muted-foreground">
              {search ? "No matching chats" : "No conversations yet"}
            </p>
            <p className="mt-1 text-[11px] text-muted-foreground/80">
              Ask a question to start a private thread.
            </p>
          </div>
        ) : (
          grouped.map((group) => (
            <div key={group.label} className="space-y-1">
              <p
                className={cn(
                  "sticky top-0 z-10 px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground backdrop-blur-sm",
                  isDrawer ? "bg-background/95" : "bg-card/95",
                )}
              >
                {group.label}
              </p>

              {group.items.map((conv) => {
                const isActive = conv.id === activeId;
                return (
                  <div
                    key={conv.id}
                    className={cn(
                      "group flex min-h-[44px] items-center gap-2 rounded-lg px-2.5 py-2.5 transition-colors xl:min-h-0 xl:py-2",
                      isActive
                        ? "bg-indigo-600/15 text-indigo-700 ring-1 ring-indigo-500/20 dark:text-indigo-300"
                        : "hover:bg-accent/70",
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => onSelect(conv.id)}
                      className="min-w-0 flex-1 cursor-pointer text-left"
                    >
                      <p className="truncate text-sm font-medium xl:text-xs">
                        {conv.title}
                      </p>
                      {search.trim() && conv.matched_excerpt && (
                        <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-muted-foreground/90">
                          {conv.matched_excerpt}
                        </p>
                      )}
                      <p className="mt-0.5 text-[11px] text-muted-foreground xl:text-[10px]">
                        {formatRelativeDate(conv.updated_at)}
                      </p>
                    </button>

                    <DropdownMenu
                      open={menuOpenId === conv.id}
                      onOpenChange={(open) =>
                        setMenuOpenId(open ? conv.id : null)
                      }
                    >
                      <DropdownMenuTrigger asChild>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="relative h-9 w-9 shrink-0 cursor-pointer opacity-100 xl:h-7 xl:w-7 xl:opacity-70 xl:group-hover:opacity-100"
                          aria-label="Conversation options"
                        >
                          <MoreHorizontal className="h-4 w-4 xl:h-3.5 xl:w-3.5" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="z-[60]">
                        <DropdownMenuLabel>Actions</DropdownMenuLabel>
                        <DropdownMenuItem
                          onClick={() => {
                            setMenuOpenId(null);
                            onRename(conv);
                          }}
                          className="cursor-pointer gap-2"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          Rename
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onClick={() => {
                            setMenuOpenId(null);
                            onDelete(conv);
                          }}
                          className="cursor-pointer gap-2 text-destructive focus:text-destructive"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Delete
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                );
              })}
            </div>
          ))
        )}
      </div>
    </div>
  );
};

export default ConversationSidebar;
