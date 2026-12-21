"use client";

import { useEffect, useMemo, useState } from "react";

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
import { ListRestart, Loader2, RefreshCw, Search } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@components/ui/button";
import { Card } from "@components/ui/card";
import { Input } from "@components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@components/ui/select";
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

import ApprovalsStats from "./approvals-stats";
import { createApprovalsColumns } from "./columns";

type ApprovalsScope = "me" | "all";
type ApprovalStatusFilter = "all" | "pending" | "approved" | "rejected";
type ApprovalsQueryKey = [
  "approvals",
  ApprovalsScope,
  string,
  ApprovalStatusFilter,
  number,
  number,
  string,
  string,
];

type ApprovalsTableProps = {
  isAdmin: boolean;
  myInitialData: ApprovalsResponse;
  adminInitialData: ApprovalsResponse;
};

const ApprovalsTable = ({
  isAdmin,
  myInitialData,
  adminInitialData,
}: ApprovalsTableProps) => {
  const [scope, setScope] = useState<ApprovalsScope>(isAdmin ? "all" : "me");
  const [filter, setFilter] = useState("");
  const globalFilter = useDebounce(filter, SEARCH_DEBOUNCE_MS);
  const [statusFilter, setStatusFilter] = useState<ApprovalStatusFilter>("all");
  const [pagination, setPagination] = useState<PaginationState>({
    pageIndex: 0,
    pageSize: DEFAULT_PAGE_SIZE,
  });
  const [sorting, setSorting] = useState<SortingState>([
    { id: "created_at", desc: true },
  ]);

  const sortBy = sorting[0]?.id ?? "created_at";
  const sortDir = sorting[0]?.desc ? "desc" : "asc";
  const isInitialQuery =
    !globalFilter &&
    statusFilter === "all" &&
    pagination.pageIndex === 0 &&
    pagination.pageSize === DEFAULT_PAGE_SIZE &&
    sortBy === "created_at" &&
    sortDir === "desc";

  const seed = scope === "all" ? adminInitialData : myInitialData;

  const fetchApprovalsClient = async ({
    queryKey,
    signal,
  }: QueryFunctionContext<ApprovalsQueryKey>): Promise<ApprovalsResponse> => {
    const [, activeScope, search, status, page, size, sort, dir] = queryKey;
    const endpoint = activeScope === "all" ? "/api/approvals" : "/api/approvals/me";
    const params = new URLSearchParams({
      page: String(page ?? 0),
      size: String(size ?? DEFAULT_PAGE_SIZE),
      sort_by: sort,
      sort_dir: dir,
    });
    if (search) params.append("search", search);
    if (status !== "all") params.append("status", status);

    const { data } = await axios.get<ApprovalsResponse>(
      `${endpoint}?${params.toString()}`,
      { signal },
    );
    return data;
  };

  const { data, isLoading, isFetching, isError, error, refetch } = useQuery<
    ApprovalsResponse,
    Error,
    ApprovalsResponse,
    ApprovalsQueryKey
  >({
    queryKey: [
      "approvals",
      scope,
      globalFilter,
      statusFilter,
      pagination.pageIndex,
      pagination.pageSize,
      sortBy,
      sortDir,
    ],
    queryFn: fetchApprovalsClient,
    initialData: isInitialQuery ? seed : undefined,
    placeholderData: keepPreviousData,
    retry: 0,
  });

  useEffect(() => {
    if (isError && error) {
      toast.error(getApiErrorMessage(error, "Failed to load approvals"));
    }
  }, [isError, error]);

  const approvals = data?.approvals ?? [];
  const total = data?.total ?? 0;

  const columns = useMemo(
    () => createApprovalsColumns(isAdmin && scope === "all", isAdmin),
    [isAdmin, scope],
  );

  const table = useReactTable({
    data: approvals,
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
    setStatusFilter("all");
    setPagination((prev) => ({ ...prev, pageIndex: 0 }));
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">Governance Approvals</h2>
          <p className="text-sm text-muted-foreground">
            Track human-in-the-loop approval requests triggered by sensitive prompts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isAdmin && (
            <Tabs
              value={scope}
              onValueChange={(val) => {
                setScope(val as ApprovalsScope);
                setPagination((prev) => ({ ...prev, pageIndex: 0 }));
              }}
            >
              <TabsList>
                <TabsTrigger value="all">All Workspace</TabsTrigger>
                <TabsTrigger value="me">My Requests</TabsTrigger>
              </TabsList>
            </Tabs>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="cursor-pointer"
            onClick={() => void refetch()}
            disabled={isFetching}
          >
            <RefreshCw className={`h-4 w-4 ${isFetching ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </div>
      </div>

      <ApprovalsStats summary={data?.summary} isLoading={isLoading} />

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 p-4">
          <Input
            wrapperClassName="w-full max-w-sm"
            startContent={<Search className="h-4 w-4" />}
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value);
              setPagination((prev) => ({ ...prev, pageIndex: 0 }));
            }}
            placeholder="Search prompt, requester, or note..."
          />
          <div className="flex flex-wrap items-center gap-2">
            {isFetching && !isLoading && (
              <span className="text-xs text-muted-foreground">Refreshing...</span>
            )}
            <Select
              value={statusFilter}
              onValueChange={(val) => {
                setStatusFilter(val as ApprovalStatusFilter);
                setPagination((prev) => ({ ...prev, pageIndex: 0 }));
              }}
            >
              <SelectTrigger className="h-9 w-[160px] text-xs">
                <SelectValue placeholder="All Statuses" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Statuses</SelectItem>
                <SelectItem value="pending">Pending</SelectItem>
                <SelectItem value="approved">Approved</SelectItem>
                <SelectItem value="rejected">Rejected</SelectItem>
              </SelectContent>
            </Select>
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
          footerHeading="Approvals"
        />
      </Card>
    </div>
  );
};

export default ApprovalsTable;
