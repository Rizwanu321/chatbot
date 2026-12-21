"use client";

import { useState } from "react";

import {
  Eye,
  LogOut,
  MoreHorizontal,
  Pencil,
  UserCheck,
  UserX,
} from "lucide-react";

import { Button } from "@components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@components/ui/dropdown-menu";
import { ADMIN_ROLES } from "@data";

import RevokeUserSessionsDialog from "./revoke-user-sessions-dialog";
import UpdateUserDialog from "./update-user-dialog";
import UpdateUserStatusDialog from "./update-user-status-dialog";
import ViewUserDialog from "./view-user-dialog";

type OptionsProps = {
  session: AuthSession | null;
  user: AdminUserItem;
};

const Options = ({ session, user }: OptionsProps) => {
  const [openView, setOpenView] = useState(false);
  const [openUpdate, setOpenUpdate] = useState(false);
  const [openToggleStatus, setOpenToggleStatus] = useState(false);
  const [openRevokeSessions, setOpenRevokeSessions] = useState(false);

  const canManageUsers = ADMIN_ROLES.some((role: string) =>
    session?.roles?.includes(role),
  );
  const isSelf = Boolean(session?.id && session.id === user.id);

  return (
    <>
      {openView && (
        <ViewUserDialog user={user} open={openView} setOpen={setOpenView} />
      )}

      {openUpdate && (
        <UpdateUserDialog
          user={user}
          session={session}
          open={openUpdate}
          setOpen={setOpenUpdate}
        />
      )}

      {openToggleStatus && (
        <UpdateUserStatusDialog
          user={user}
          open={openToggleStatus}
          setOpen={setOpenToggleStatus}
        />
      )}

      {openRevokeSessions && (
        <RevokeUserSessionsDialog
          user={user}
          open={openRevokeSessions}
          setOpen={setOpenRevokeSessions}
        />
      )}

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" className="h-8 w-8 cursor-pointer p-0">
            <span className="sr-only">Open menu</span>
            <MoreHorizontal className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuLabel>Actions</DropdownMenuLabel>
          <DropdownMenuItem
            onClick={() => setOpenView(true)}
            className="cursor-pointer gap-2"
          >
            <Eye className="h-4 w-4" />
            View Details
          </DropdownMenuItem>
          {canManageUsers && (
            <>
              <DropdownMenuItem
                onClick={() => setOpenUpdate(true)}
                className="cursor-pointer gap-2"
              >
                <Pencil className="h-4 w-4" />
                Edit User
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={user.active_sessions === 0}
                onClick={() => setOpenRevokeSessions(true)}
                className="cursor-pointer gap-2"
              >
                <LogOut className="h-4 w-4" />
                Revoke Sessions
              </DropdownMenuItem>
              {!isSelf && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onClick={() => setOpenToggleStatus(true)}
                    className={
                      user.is_active
                        ? "cursor-pointer gap-2 text-destructive focus:text-destructive"
                        : "cursor-pointer gap-2"
                    }
                  >
                    {user.is_active ? (
                      <>
                        <UserX className="h-4 w-4" />
                        Deactivate
                      </>
                    ) : (
                      <>
                        <UserCheck className="h-4 w-4" />
                        Activate
                      </>
                    )}
                  </DropdownMenuItem>
                </>
              )}
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
};

export default Options;
