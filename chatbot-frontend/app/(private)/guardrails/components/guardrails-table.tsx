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
import {
  DEFAULT_PAGE_SIZE,
  GUARDRAIL_REASON_META,
  SEARCH_DEBOUNCE_MS,
} from "@data";
import { getApiErrorMessage } from "@lib/api-error";
import axios from "@config/axios";
import { useDebounce } from "@hooks/use-debounce";

import columns from "./columns";
import GuardrailsStats from "./guardrails-stats";

type ActionFilter =
  | "all"
  | "guardrail_input_blocked"
  | "guardrail_output_blocked";

type GuardrailsQueryKey = [
  "guardrail-events",
  string,
  ActionFilter,
  string,
  number,
  number,
  string,
  string,
];

type GuardrailsTableProps = {
  initialData: GuardrailAuditResponse;
};

const GuardrailsTable = ({ initialData }: GuardrailsTableProps) => {
  const [filter, setFilter] = useState("");
  const globalFilter = useDebounce(filter, SEARCH_DEBOUNCE_MS);
  const [actionFilter, setActionFilter] = useState<ActionFilter>("all");
  const [reasonFilter, setReasonFilter] = useState<string>("all");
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
    actionFilter === "all" &&
    reasonFilter === "all" &&
    pagination.pageIndex === 0 &&
    pagination.pageSize === DEFAULT_PAGE_SIZE &&
    sortBy === "created_at" &&
    sortDir === "desc";

  const fetchGuardrailEventsClient = async ({
    queryKey,
    signal,
  }: QueryFunctionContext<GuardrailsQueryKey>): Promise<GuardrailAuditResponse> => {
    const [, search, action, reason, page, size, sort, dir] = queryKey;
    const params = new URLSearchParams({
      page: String(page ?? 0),
      size: String(size ?? DEFAULT_PAGE_SIZE),
      sort_by: sort,
      sort_dir: dir,
    });
    if (search) params.append("search", search);
    if (action !== "all") params.append("action", action);
    if (reason !== "all") params.append("reason", reason);

    const { data } = await axios.get<GuardrailAuditResponse>(
      `/api/admin/guardrails/events?${params.toString()}`,
      { signal },
    );
    return data;
  };

  const { data, isLoading, isFetching, isError, error, refetch } = useQuery<
    GuardrailAuditResponse,
    Error,
    GuardrailAuditResponse,
    GuardrailsQueryKey
  >({
    queryKey: [
      "guardrail-events",
      globalFilter,
      actionFilter,
      reasonFilter,
      pagination.pageIndex,
      pagination.pageSize,
      sortBy,
      sortDir,
    ],
    queryFn: fetchGuardrailEventsClient,
    initialData: isInitialQuery ? initialData : undefined,
    placeholderData: keepPreviousData,
    retry: 0,
  });

  useEffect(() => {
    if (isError && error) {
      toast.error(getApiErrorMessage(error, "Failed to load guardrail events"));
    }
  }, [isError, error]);

  const events = data?.events ?? [];
  const total = data?.total ?? 0;

  const table = useReactTable({
    data: events,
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
    setActionFilter("all");
    setReasonFilter("all");
    setPagination((prev) => ({ ...prev, pageIndex: 0 }));
  };

  const reasonOptions = Object.entries(GUARDRAIL_REASON_META);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">
            Guardrails Audit
          </h2>
          <p className="text-sm text-muted-foreground">
            Inspect blocked input prompts and output guardrail interventions
            across all workspace users.
          </p>
        </div>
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

      <GuardrailsStats summary={data?.summary} isLoading={isLoading} />

      <Card className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-border/60 p-4 lg:flex-row lg:items-center lg:justify-between">
          <Input
            wrapperClassName="w-full max-w-sm"
            startContent={<Search className="h-4 w-4" />}
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value);
              setPagination((prev) => ({ ...prev, pageIndex: 0 }));
            }}
            placeholder="Search user, email, prompt, or rule..."
          />

          <div className="flex flex-wrap items-center gap-3">
            {isFetching && !isLoading && (
              <span className="text-xs text-muted-foreground">Refreshing...</span>
            )}

            <Select
              value={reasonFilter}
              onValueChange={(val) => {
                setReasonFilter(val);
                setPagination((prev) => ({ ...prev, pageIndex: 0 }));
              }}
            >
              <SelectTrigger className="h-9 w-[190px]">
                <SelectValue placeholder="Filter by rule" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All rules</SelectItem>
                {reasonOptions.map(([key, meta]) => (
                  <SelectItem key={key} value={key}>
                    {meta.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Tabs
              value={actionFilter}
              onValueChange={(val) => {
                setActionFilter(val as ActionFilter);
                setPagination((prev) => ({ ...prev, pageIndex: 0 }));
              }}
            >
              <TabsList>
                <TabsTrigger value="all">All</TabsTrigger>
                <TabsTrigger value="guardrail_input_blocked">
                  Input
                </TabsTrigger>
                <TabsTrigger value="guardrail_output_blocked">
                  Output
                </TabsTrigger>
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
                      : flexRender(
                          header.column.columnDef.header,
                          header.getContext(),
                        )}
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
                      {flexRender(
                        cell.column.columnDef.cell,
                        cell.getContext(),
                      )}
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
          footerHeading="Events"
        />
      </Card>
    </div>
  );
};

export default GuardrailsTable;
