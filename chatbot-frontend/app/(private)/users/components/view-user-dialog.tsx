"use client";

import { useState } from "react";

import {
  Activity,
  Calendar,
  Check,
  Copy,
  FileText,
  Mail,
  MessageSquare,
  Shield,
  ShieldCheck,
  X,
} from "lucide-react";

import { Avatar, AvatarFallback } from "@components/ui/avatar";
import { Badge } from "@components/ui/badge";
import { Button } from "@components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@components/ui/dialog";
import { ScrollArea } from "@components/ui/scroll-area";
import { ROLES, USER_ROLE_META, USER_STATUS_META } from "@data";
import { formatDateTime, formatRelativeDate, getInitials } from "@lib/utils";

type ViewUserDialogProps = {
  user: AdminUserItem | null;
  open: boolean;
  setOpen: (open: boolean) => void;
};

const ViewUserDialog = ({ user, open, setOpen }: ViewUserDialogProps) => {
  const [copiedId, setCopiedId] = useState(false);

  const handleCopyId = async () => {
    if (!user?.id) return;
    try {
      await navigator.clipboard.writeText(user.id);
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 1800);
    } catch {
      // Clipboard write unavailable in this context.
    }
  };

  const isAdmin = user?.roles?.includes(ROLES.ADMIN) ?? false;
  const roleMeta = isAdmin ? USER_ROLE_META.admin : USER_ROLE_META.user;
  const statusMeta = user?.is_active
    ? USER_STATUS_META.active
    : USER_STATUS_META.inactive;

  return (
    <Dialog open={open} onOpenChange={setOpen} aria-hidden={!open}>
      <DialogContent
        onOpenAutoFocus={(e) => e.preventDefault()}
        aria-label="View User Dialog"
        className="max-w-xl"
      >
        <DialogHeader>
          <DialogTitle>User Details</DialogTitle>
          <DialogDescription>
            Account profile, workspace permissions, and activity overview.
          </DialogDescription>
        </DialogHeader>

        {user && (
          <ScrollArea className="max-h-96 w-full">
            <div className="space-y-4 p-1 text-sm">
              <div className="flex items-center gap-3 rounded-xl border border-border/70 bg-muted/30 p-4">
                <Avatar className="h-11 w-11">
                  <AvatarFallback>{getInitials(user.full_name)}</AvatarFallback>
                </Avatar>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="truncate text-base font-semibold">{user.full_name}</p>
                    <Badge variant={roleMeta.tone}>
                      {isAdmin ? (
                        <ShieldCheck className="h-3 w-3" />
                      ) : (
                        <Shield className="h-3 w-3" />
                      )}
                      {roleMeta.label}
                    </Badge>
                    <Badge variant={statusMeta.tone}>{statusMeta.label}</Badge>
                  </div>
                  <p className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-muted-foreground">
                    <Mail className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{user.email}</span>
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-lg border border-border/70 bg-card p-3">
                  <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <FileText className="h-3.5 w-3.5 text-indigo-500" />
                    Documents
                  </p>
                  <p className="mt-1 text-xl font-bold">{user.document_count}</p>
                </div>
                <div className="rounded-lg border border-border/70 bg-card p-3">
                  <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <MessageSquare className="h-3.5 w-3.5 text-sky-500" />
                    Chats
                  </p>
                  <p className="mt-1 text-xl font-bold">{user.conversation_count}</p>
                </div>
                <div className="rounded-lg border border-border/70 bg-card p-3">
                  <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Activity className="h-3.5 w-3.5 text-emerald-500" />
                    Sessions
                  </p>
                  <p className="mt-1 text-xl font-bold">{user.active_sessions}</p>
                </div>
              </div>

              <div className="space-y-2.5 rounded-xl border border-border/70 bg-muted/30 p-4 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">User ID</span>
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-[11px]">{user.id}</span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-6 cursor-pointer gap-1 px-2 text-xs"
                      onClick={() => void handleCopyId()}
                    >
                      {copiedId ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-500" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          Copy
                        </>
                      )}
                    </Button>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-border/50 pt-2.5">
                  <span className="text-muted-foreground">Workspace</span>
                  <Badge variant="outline">{user.tenant_id}</Badge>
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-border/50 pt-2.5">
                  <span className="text-muted-foreground">Groups</span>
                  <div className="flex flex-wrap justify-end gap-1">
                    {user.groups?.length ? (
                      user.groups.map((group) => (
                        <Badge key={group} variant="secondary">
                          {group}
                        </Badge>
                      ))
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-border/50 pt-2.5">
                  <span className="text-muted-foreground">Last Sign In</span>
                  <span className="font-medium">
                    {user.last_login_at
                      ? `${formatDateTime(user.last_login_at)} (${formatRelativeDate(user.last_login_at)})`
                      : "Never"}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-border/50 pt-2.5">
                  <span className="flex items-center gap-1 text-muted-foreground">
                    <Calendar className="h-3.5 w-3.5" />
                    Joined
                  </span>
                  <span>{formatDateTime(user.created_at)}</span>
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-border/50 pt-2.5">
                  <span className="text-muted-foreground">Last Updated</span>
                  <span>{formatDateTime(user.updated_at)}</span>
                </div>
              </div>
            </div>
          </ScrollArea>
        )}

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => setOpen(false)}
            className="cursor-pointer"
          >
            <X className="h-4 w-4" />
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default ViewUserDialog;
