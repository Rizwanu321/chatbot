"use client";

import { useEffect, useState } from "react";

import type { Table } from "@tanstack/react-table";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { Button } from "@components/ui/button";
import { Input } from "@components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@components/ui/select";
import { PAGE_SIZES } from "@data";

type TablePaginationControlsProps<TData> = {
  table: Table<TData>;
  totalElementsCount: number;
  footerHeading: string;
};

export function TablePaginationControls<TData>({
  table,
  totalElementsCount,
  footerHeading,
}: TablePaginationControlsProps<TData>) {
  const { pageIndex, pageSize } = table.getState().pagination;
  const pageCount = Math.max(1, table.getPageCount());
  const start = totalElementsCount === 0 ? 0 : pageIndex * pageSize + 1;
  const end = Math.min(totalElementsCount, (pageIndex + 1) * pageSize);

  const [goToPage, setGoToPage] = useState(String(pageIndex + 1));

  useEffect(() => {
    setGoToPage(String(pageIndex + 1));
  }, [pageIndex]);

  const commitGoToPage = (raw: string) => {
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) {
      setGoToPage(String(pageIndex + 1));
      return;
    }
    const clamped = Math.min(pageCount, Math.max(1, Math.floor(parsed)));
    table.setPageIndex(clamped - 1);
    setGoToPage(String(clamped));
  };

  return (
    <div className="flex flex-col items-center justify-between gap-3 border-t border-border/60 px-4 py-3 sm:flex-row">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <span>
          Total {footerHeading}:{" "}
          <span className="font-medium text-foreground">{totalElementsCount}</span>
        </span>
        {totalElementsCount > 0 && (
          <span className="hidden sm:inline">
            (Showing <span className="font-medium text-foreground">{start}</span>–
            <span className="font-medium text-foreground">{end}</span>)
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-center gap-3 sm:gap-4">
        <div className="flex items-center gap-2">
          <span className="text-xs text-muted-foreground">Rows</span>
          <Select
            value={String(pageSize)}
            onValueChange={(value) => {
              table.setPageSize(Number(value));
              table.setPageIndex(0);
            }}
          >
            <SelectTrigger className="h-8 w-[72px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PAGE_SIZES.map((size) => (
                <SelectItem key={size} value={String(size)}>
                  {size}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex items-center gap-1.5">
          <span className="text-xs text-muted-foreground">Go to</span>
          <Input
            type="number"
            min={1}
            max={pageCount}
            aria-label="Go to page"
            value={goToPage}
            onChange={(e) => setGoToPage(e.target.value)}
            onBlur={(e) => commitGoToPage(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                commitGoToPage(goToPage);
              }
            }}
            className="h-8 w-14 px-2 text-center text-xs"
          />
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="cursor-pointer"
            onClick={() => table.previousPage()}
            disabled={!table.getCanPreviousPage()}
          >
            <ChevronLeft className="h-4 w-4" />
            Prev
          </Button>
          <span className="min-w-[80px] text-center text-xs text-muted-foreground">
            Page {pageIndex + 1} of {pageCount}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="cursor-pointer"
            onClick={() => table.nextPage()}
            disabled={!table.getCanNextPage()}
          >
            Next
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </div>
  );
}
