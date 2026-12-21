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
import { ListRestart, Loader2, RefreshCw, Search, UserPlus } from "lucide-react";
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

import { createUsersColumns } from "./columns";
import CreateUserDialog from "./create-user-dialog";
import UsersStats from "./users-stats";

type RoleFilter = "all" | "admin" | "user";
type StatusFilter = "all" | "active" | "inactive";

type UsersQueryKey = [
  "admin-users",
  string,
  RoleFilter,
  StatusFilter,
  number,
  number,
  string,
  string,
];

type UsersTableProps = {
  initialData: AdminUsersResponse;
  session: AuthSession | null;
};

const UsersTable = ({ initialData, session }: UsersTableProps) => {
  const [filter, setFilter] = useState("");
  const globalFilter = useDebounce(filter, SEARCH_DEBOUNCE_MS);
  const [roleFilter, setRoleFilter] = useState<RoleFilter>("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [pagination, setPagination] = useState<PaginationState>({
    pageIndex: 0,
    pageSize: DEFAULT_PAGE_SIZE,
  });
  const [sorting, setSorting] = useState<SortingState>([
    { id: "created_at", desc: true },
  ]);
  const [openCreateDialog, setOpenCreateDialog] = useState(false);

  const sortBy = sorting[0]?.id ?? "created_at";
  const sortDir = sorting[0]?.desc ? "desc" : "asc";
  const isInitialQuery =
    !globalFilter &&
    roleFilter === "all" &&
    statusFilter === "all" &&
    pagination.pageIndex === 0 &&
    pagination.pageSize === DEFAULT_PAGE_SIZE &&
    sortBy === "created_at" &&
    sortDir === "desc";

  const fetchUsersClient = async ({
    queryKey,
    signal,
  }: QueryFunctionContext<UsersQueryKey>): Promise<AdminUsersResponse> => {
    const [, search, role, status, page, size, sort, dir] = queryKey;
    const params = new URLSearchParams({
      page: String(page ?? 0),
      size: String(size ?? DEFAULT_PAGE_SIZE),
      sort_by: sort,
      sort_dir: dir,
    });
    if (search) params.append("search", search);
    if (role !== "all") params.append("role", role);
    if (status !== "all") params.append("status", status);

    const { data } = await axios.get<AdminUsersResponse>(
      `/api/admin/users?${params.toString()}`,
      { signal },
    );
    return data;
  };

  const { data, isLoading, isFetching, isError, error, refetch } = useQuery<
    AdminUsersResponse,
    Error,
    AdminUsersResponse,
    UsersQueryKey
  >({
    queryKey: [
      "admin-users",
      globalFilter,
      roleFilter,
      statusFilter,
      pagination.pageIndex,
      pagination.pageSize,
      sortBy,
      sortDir,
    ],
    queryFn: fetchUsersClient,
    initialData: isInitialQuery ? initialData : undefined,
    placeholderData: keepPreviousData,
    retry: 0,
  });

  useEffect(() => {
    if (isError && error) {
      toast.error(getApiErrorMessage(error, "Failed to load users"));
    }
  }, [isError, error]);

  const users = data?.users ?? [];
  const total = data?.total ?? 0;

  const columns = useMemo(() => createUsersColumns(session), [session]);

  const table = useReactTable({
    data: users,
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
    setRoleFilter("all");
    setStatusFilter("all");
    setPagination((prev) => ({ ...prev, pageIndex: 0 }));
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">Users</h2>
          <p className="text-sm text-muted-foreground">
            Manage workspace accounts, administrator permissions, and active sessions.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void refetch()}
            disabled={isFetching}
            className="cursor-pointer"
          >
            <RefreshCw className={`h-4 w-4 ${isFetching ? "animate-spin" : ""}`} />
            Refresh
          </Button>
          <Button
            type="button"
            variant="gradient"
            size="sm"
            onClick={() => setOpenCreateDialog(true)}
            className="cursor-pointer"
          >
            <UserPlus className="h-4 w-4" />
            Add User
          </Button>
        </div>
      </div>

      <UsersStats summary={data?.summary} isLoading={isLoading} />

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
            placeholder="Search name, email, or user ID..."
          />

          <div className="flex flex-wrap items-center gap-3">
            {isFetching && !isLoading && (
              <span className="text-xs text-muted-foreground">Refreshing...</span>
            )}

            <Select
              value={roleFilter}
              onValueChange={(val) => {
                setRoleFilter(val as RoleFilter);
                setPagination((prev) => ({ ...prev, pageIndex: 0 }));
              }}
            >
              <SelectTrigger className="h-9 w-[160px]">
                <SelectValue placeholder="Filter by role" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All roles</SelectItem>
                <SelectItem value="admin">Administrators</SelectItem>
                <SelectItem value="user">Members</SelectItem>
              </SelectContent>
            </Select>

            <Tabs
              value={statusFilter}
              onValueChange={(val) => {
                setStatusFilter(val as StatusFilter);
                setPagination((prev) => ({ ...prev, pageIndex: 0 }));
              }}
            >
              <TabsList>
                <TabsTrigger value="all">All</TabsTrigger>
                <TabsTrigger value="active">Active</TabsTrigger>
                <TabsTrigger value="inactive">Inactive</TabsTrigger>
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
          footerHeading="Users"
        />
      </Card>

      {openCreateDialog && (
        <CreateUserDialog
          open={openCreateDialog}
          setOpen={setOpenCreateDialog}
        />
      )}
    </div>
  );
};

export default UsersTable;
