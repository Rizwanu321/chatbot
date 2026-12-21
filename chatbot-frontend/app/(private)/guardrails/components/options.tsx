"use client";

import { useState } from "react";

import { Eye, MoreHorizontal, Trash2 } from "lucide-react";

import { Button } from "@components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@components/ui/dropdown-menu";

import DeleteGuardrailDialog from "./delete-guardrail-dialog";
import ViewGuardrailDialog from "./view-guardrail-dialog";

type OptionsProps = {
  event: GuardrailAuditItem;
};

const Options = ({ event }: OptionsProps) => {
  const [openView, setOpenView] = useState(false);
  const [openDelete, setOpenDelete] = useState(false);

  return (
    <>
      {openView && (
        <ViewGuardrailDialog
          event={event}
          open={openView}
          setOpen={setOpenView}
        />
      )}
      {openDelete && (
        <DeleteGuardrailDialog
          event={event}
          open={openDelete}
          setOpen={setOpenDelete}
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
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onClick={() => setOpenDelete(true)}
            className="cursor-pointer gap-2 text-destructive focus:text-destructive"
          >
            <Trash2 className="h-4 w-4" />
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
};

export default Options;
