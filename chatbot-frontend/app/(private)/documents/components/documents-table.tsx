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
import { FilePlus2, ListRestart, Loader2, Search } from "lucide-react";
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
import { TablePaginationControls } from "@components/common/table-pagination-controls";
import { DEFAULT_PAGE_SIZE, SEARCH_DEBOUNCE_MS } from "@data";
import { getApiErrorMessage } from "@lib/api-error";
import axios from "@config/axios";
import { useDebounce } from "@hooks/use-debounce";

import columns from "./columns";
import CreateDocumentDialog from "./create-document-dialog";

type DocumentsQueryKey = ["documents", string, number, number, string, string];

type DocumentsTableProps = {
  initialData: DocumentsResponse;
};

const DocumentsTable = ({ initialData }: DocumentsTableProps) => {
  const [filter, setFilter] = useState("");
  const globalFilter = useDebounce(filter, SEARCH_DEBOUNCE_MS);
  const [pagination, setPagination] = useState<PaginationState>({
    pageIndex: 0,
    pageSize: DEFAULT_PAGE_SIZE,
  });
  const [sorting, setSorting] = useState<SortingState>([
    { id: "created_at", desc: true },
  ]);
  const [openCreate, setOpenCreate] = useState(false);

  const sortBy = sorting[0]?.id ?? "created_at";
  const sortDir = sorting[0]?.desc ? "desc" : "asc";
  const isInitialQuery =
    !globalFilter &&
    pagination.pageIndex === 0 &&
    pagination.pageSize === DEFAULT_PAGE_SIZE &&
    sortBy === "created_at" &&
    sortDir === "desc";

  const getDocuments = async ({
    queryKey,
    signal,
  }: QueryFunctionContext<DocumentsQueryKey>): Promise<DocumentsResponse> => {
    const [, search, page, size, sort, dir] = queryKey;
    const params = new URLSearchParams({
      page: String(page ?? 0),
      size: String(size ?? DEFAULT_PAGE_SIZE),
      sort_by: sort,
      sort_dir: dir,
    });

    if (search) params.append("search", search);

    const { data } = await axios.get<DocumentsResponse>(
      `/api/documents?${params.toString()}`,
      { signal },
    );
    return data;
  };

  const { data, isLoading, isFetching, isError, error } = useQuery<
    DocumentsResponse,
    Error,
    DocumentsResponse,
    DocumentsQueryKey
  >({
    queryKey: [
      "documents",
      globalFilter,
      pagination.pageIndex,
      pagination.pageSize,
      sortBy,
      sortDir,
    ],
    queryFn: getDocuments,
    initialData: isInitialQuery ? initialData : undefined,
    placeholderData: keepPreviousData,
    retry: 0,
    refetchInterval: (query) => {
      const hasProcessing = query.state.data?.documents?.some(
        (doc) => doc.status === "processing",
      );
      return hasProcessing ? 4000 : false;
    },
  });

  useEffect(() => {
    if (isError && error) {
      toast.error(getApiErrorMessage(error, "Failed to load documents"));
    }
  }, [isError, error]);

  const documents = data?.documents ?? [];
  const total = data?.total ?? 0;

  const table = useReactTable({
    data: documents,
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
    setPagination((prev) => ({ ...prev, pageIndex: 0 }));
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">Your Documents</h2>
          <p className="text-sm text-muted-foreground">
            Private knowledge base files indexed exclusively for your account.
          </p>
        </div>
        <Button
          type="button"
          variant="gradient"
          className="cursor-pointer"
          onClick={() => setOpenCreate(true)}
        >
          <FilePlus2 className="h-4 w-4" />
          Upload Document
        </Button>
      </div>

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 p-4">
          <div className="flex flex-1 flex-wrap items-center gap-2">
            <Input
              wrapperClassName="w-full max-w-sm"
              startContent={<Search className="h-4 w-4" />}
              value={filter}
              onChange={(e) => {
                setFilter(e.target.value);
                setPagination((prev) => ({ ...prev, pageIndex: 0 }));
              }}
              placeholder="Search documents by title..."
            />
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
          {isFetching && !isLoading && (
            <span className="text-xs text-muted-foreground">Refreshing...</span>
          )}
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
          footerHeading="Documents"
        />
      </Card>

      {openCreate && (
        <CreateDocumentDialog open={openCreate} setOpen={setOpenCreate} />
      )}
    </div>
  );
};

export default DocumentsTable;
