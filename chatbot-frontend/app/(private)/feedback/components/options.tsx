"use client";

import { useState } from "react";

import { Eye, MoreHorizontal, Pencil, Trash2 } from "lucide-react";

import { Button } from "@components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@components/ui/dropdown-menu";

import DeleteFeedbackDialog from "./delete-feedback-dialog";
import UpdateFeedbackDialog from "./update-feedback-dialog";
import ViewFeedbackDialog from "./view-feedback-dialog";

type OptionsProps = {
  feedback: FeedbackItem;
};

const Options = ({ feedback }: OptionsProps) => {
  const [openView, setOpenView] = useState(false);
  const [openUpdate, setOpenUpdate] = useState(false);
  const [openDelete, setOpenDelete] = useState(false);

  return (
    <>
      {openView && (
        <ViewFeedbackDialog
          feedback={feedback}
          open={openView}
          setOpen={setOpenView}
        />
      )}
      {openUpdate && (
        <UpdateFeedbackDialog
          feedback={feedback}
          open={openUpdate}
          setOpen={setOpenUpdate}
        />
      )}
      {openDelete && (
        <DeleteFeedbackDialog
          feedback={feedback}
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
            View
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => setOpenUpdate(true)}
            className="cursor-pointer gap-2"
          >
            <Pencil className="h-4 w-4" />
            Edit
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
