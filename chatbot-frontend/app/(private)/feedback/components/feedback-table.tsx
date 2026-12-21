"use client";

import { useEffect, useState } from "react";

import {
  keepPreviousData,
  type QueryFunctionContext,
  useQuery,
} from "@tanstack/react-query";
import {
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  type PaginationState,
  type SortingState,
  useReactTable,
} from "@tanstack/react-table";
import { ListRestart, Loader2, Plus, Search } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@components/ui/button";
import { Card } from "@components/ui/card";
import { Input } from "@components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@components/ui/tabs";
import { TablePaginationControls } from "@components/common/table-pagination-controls";
import { DEFAULT_PAGE_SIZE, SEARCH_DEBOUNCE_MS } from "@data";
import { getApiErrorMessage } from "@lib/api-error";
import axios from "@config/axios";
import { useDebounce } from "@hooks/use-debounce";

import columns from "./columns";
import CreateFeedbackDialog from "./create-feedback-dialog";
import FeedbackStats from "./feedback-stats";

type RatingFilter = "all" | "1" | "0" | "-1";
type FeedbackQueryKey = [
  "feedback",
  string,
  RatingFilter,
  number,
  number,
  string,
  string,
];

type FeedbackTableProps = {
  initialData: FeedbackResponse;
};

const FeedbackTable = ({ initialData }: FeedbackTableProps) => {
  const [filter, setFilter] = useState("");
  const globalFilter = useDebounce(filter, SEARCH_DEBOUNCE_MS);
  const [ratingFilter, setRatingFilter] = useState<RatingFilter>("all");
  const [pagination, setPagination] = useState<PaginationState>({
    pageIndex: 0,
    pageSize: DEFAULT_PAGE_SIZE,
  });
  const [sorting, setSorting] = useState<SortingState>([
    { id: "created_at", desc: true },
  ]);
  const [createOpen, setCreateOpen] = useState(false);

  const sortBy = sorting[0]?.id ?? "created_at";
  const sortDir = sorting[0]?.desc ? "desc" : "asc";
  const isInitialQuery =
    !globalFilter &&
    ratingFilter === "all" &&
    pagination.pageIndex === 0 &&
    pagination.pageSize === DEFAULT_PAGE_SIZE &&
    sortBy === "created_at" &&
    sortDir === "desc";

  const fetchFeedbackClient = async ({
    queryKey,
    signal,
  }: QueryFunctionContext<FeedbackQueryKey>): Promise<FeedbackResponse> => {
    const [, search, rating, page, size, sort, dir] = queryKey;
    const params = new URLSearchParams({
      page: String(page ?? 0),
      size: String(size ?? DEFAULT_PAGE_SIZE),
      sort_by: sort,
      sort_dir: dir,
    });
    if (search) params.append("search", search);
    if (rating !== "all") params.append("rating", rating);

    const { data } = await axios.get<FeedbackResponse>(
      `/api/feedback?${params.toString()}`,
      { signal },
    );
    return data;
  };

  const { data, isLoading, isFetching, isError, error } = useQuery<
    FeedbackResponse,
    Error,
    FeedbackResponse,
    FeedbackQueryKey
  >({
    queryKey: [
      "feedback",
      globalFilter,
      ratingFilter,
      pagination.pageIndex,
      pagination.pageSize,
      sortBy,
      sortDir,
    ],
    queryFn: fetchFeedbackClient,
    initialData: isInitialQuery ? initialData : undefined,
    placeholderData: keepPreviousData,
    retry: 0,
  });

  useEffect(() => {
    if (isError && error) {
      toast.error(getApiErrorMessage(error, "Failed to load feedback"));
    }
  }, [isError, error]);

  const feedback = data?.feedback ?? [];
  const total = data?.total ?? 0;

  const table = useReactTable({
    data: feedback,
    columns,
    pageCount: Math.max(1, Math.ceil(total / pagination.pageSize)),
    state: { pagination, sorting, globalFilter },
    onPaginationChange: setPagination,
    onSortingChange: (updater) => {
      setSorting(updater);
      setPagination((prev) => ({ ...prev, pageIndex: 0 }));
    },
    manualPagination: true,
    manualSorting: true,
    manualFiltering: true,
    sortDescFirst: false,
    getCoreRowModel: getCoreRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  const resetFilters = () => {
    setFilter("");
    setRatingFilter("all");
    setPagination((prev) => ({ ...prev, pageIndex: 0 }));
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">My Feedback</h2>
          <p className="text-sm text-muted-foreground">
            Review, filter, or update feedback entries tied to your AI conversations and
            documents.
          </p>
        </div>
        <Button
          type="button"
          variant="gradient"
          className="cursor-pointer"
          onClick={() => setCreateOpen(true)}
        >
          <Plus className="h-4 w-4" />
          New Feedback
        </Button>
      </div>

      <FeedbackStats summary={data?.summary} isLoading={isLoading} />

      <Card className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-border/60 p-4 sm:flex-row sm:items-center sm:justify-between">
          <Input
            wrapperClassName="w-full max-w-sm"
            startContent={<Search className="h-4 w-4" />}
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value);
              setPagination((prev) => ({ ...prev, pageIndex: 0 }));
            }}
            placeholder="Search notes, documents, or chats..."
          />

          <div className="flex flex-wrap items-center gap-3">
            {isFetching && !isLoading && (
              <span className="text-xs text-muted-foreground">Refreshing...</span>
            )}
            <Tabs
              value={ratingFilter}
              onValueChange={(val) => {
                setRatingFilter(val as RatingFilter);
                setPagination((prev) => ({ ...prev, pageIndex: 0 }));
              }}
            >
              <TabsList>
                <TabsTrigger value="all">All</TabsTrigger>
                <TabsTrigger value="1">Positive</TabsTrigger>
                <TabsTrigger value="0">Neutral</TabsTrigger>
                <TabsTrigger value="-1">Negative</TabsTrigger>
              </TabsList>
            </Tabs>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={resetFilters}
              className="h-9 cursor-pointer gap-1.5 text-xs"
            >
              <ListRestart className="h-3.5 w-3.5" />
              Reset
            </Button>
          </div>
        </div>

        <Table>
          <TableHeader>
            {table.getHeaderGroups().map((headerGroup) => (
              <TableRow key={headerGroup.id}>
                {headerGroup.headers.map((header) => (
                  <TableHead key={header.id}>
                    {header.isPlaceholder
                      ? null
                      : flexRender(header.column.columnDef.header, header.getContext())}
                  </TableHead>
                ))}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {isLoading ? (
              <TableRow>
                <TableCell colSpan={columns.length} className="h-24 text-center">
                  <Loader2 className="mx-auto h-6 w-6 animate-spin text-primary" />
                </TableCell>
              </TableRow>
            ) : table.getRowModel().rows.length ? (
              table.getRowModel().rows.map((row) => (
                <TableRow
                  key={row.id}
                  data-state={row.getIsSelected() && "selected"}
                >
                  {row.getVisibleCells().map((cell) => (
                    <TableCell key={cell.id}>
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </TableCell>
                  ))}
                </TableRow>
              ))
            ) : (
              <TableRow>
                <TableCell
                  colSpan={columns.length}
                  className="h-24 text-center text-muted-foreground"
                >
                  No results.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>

        <TablePaginationControls
          table={table}
          totalElementsCount={total}
          footerHeading="Feedback"
        />
      </Card>

      {createOpen && (
        <CreateFeedbackDialog open={createOpen} setOpen={setCreateOpen} />
      )}
    </div>
  );
};

export default FeedbackTable;
