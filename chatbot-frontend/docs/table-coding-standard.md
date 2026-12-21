# Table Coding Standards (Frontend)

This document captures the **exact** table architecture used across this project.
Always refer to `event-history` (cnc-frontend) and `leave-requests` (frontend-service) as the canonical reference implementations.

---

## 1. File Structure Per Feature

```
app/(private)/<feature>/
├── page.tsx                     ← async Server Component, no "use client"
└── components/
    ├── index.ts                 ← barrel re-exports
    ├── columns.tsx              ← ColumnDef array or factory function only
    ├── <feature>-table.tsx      ← client: query + filters + sort + pagination + table render
    └── options.tsx              ← row actions only (view / edit / delete)
```

---

## 2. `page.tsx` — Server Component

- **Never** add `"use client"`.
- Fetch initial data server-side (page 0, default size).
- Pass `getToken()` and `getRefreshToken()` **inside each fetch function**, not in the page component.
- All server-side fetch functions go **at the bottom** of the file, after `export default`.
- Use `Promise.all` when fetching multiple sources in parallel.
- Every fetch function wraps in `try/catch` with `AxiosError` logging and a safe fallback return.
- Pass fetched data as props to the client table component.

```tsx
// page.tsx
import axios from "@config/axios";
import { AxiosError } from "axios";
import { getToken } from "@lib/getToken";
import { getRefreshToken } from "@lib/getRefreshToken";
import { FeatureTable } from "./components";

const FeaturePage = async () => {
    const [pagedData, extraData] = await Promise.all([
        fetchFeatureList(),
        fetchExtraData(),
    ]);

    return (
        <div className="flex flex-col gap-6">
            <h1 className="text-[1.6rem] font-extrabold text-primary tracking-tight leading-none">
                Feature Title
            </h1>
            <FeatureTable
                initialData={pagedData.content}
                totalPages={pagedData.totalPages}
                totalElements={pagedData.totalElements}
                extraData={extraData}
            />
        </div>
    );
};

export default FeaturePage;

// ─── Server-side data fetching ────────────────────────────────────────────────

const fetchFeatureList = async (): Promise<PagedResponse<FeatureItem>> => {
    const token        = await getToken();
    const refreshToken = await getRefreshToken();
    try {
        const { data } = await axios.get<PagedResponse<FeatureItem>>(
            "/cnc/api/feature?page=0&size=20",
            { headers: { cookie: `JWT_TOKEN=${token};REFRESH_TOKEN=${refreshToken}` } }
        );
        return data;
    } catch (error: unknown) {
        const errorData = (error as AxiosError)?.response?.data as ErrorData;
        console.error(errorData?.message);
        return { content: [], totalPages: 0, totalElements: 0, page: 0, size: 20, first: true, last: true };
    }
};

const fetchExtraData = async (): Promise<ExtraItem[]> => {
    const token        = await getToken();
    const refreshToken = await getRefreshToken();
    try {
        const { data } = await axios.get<ExtraItem[]>(
            "/cnc/api/extra",
            { headers: { cookie: `JWT_TOKEN=${token};REFRESH_TOKEN=${refreshToken}` } }
        );
        return data;
    } catch (error: unknown) {
        const errorData = (error as AxiosError)?.response?.data as ErrorData;
        console.error(errorData?.message);
        return [];
    }
};
```

---

## 3. `columns.tsx` — Column Definitions Only

- Always `"use client"`.
- Contains **only** column definitions — no query logic, no state.
- Two patterns depending on whether columns need props (e.g. session):

### Pattern A — Simple array (no props needed)

```tsx
"use client";
import { ColumnDef } from "@tanstack/react-table";
import { Button } from "@components/ui/button";
import { ArrowUpDown } from "lucide-react";
import { format } from "date-fns";
import { cn } from "@lib/utils";
import Options from "./options";

const STATUS_BADGE: Record<string, string> = {
    ACTIVE:   "bg-green-500/10 text-green-500 border border-green-500/20",
    INACTIVE: "bg-muted/60 text-muted-foreground border border-border",
};

const columns: ColumnDef<FeatureItem>[] = [
    {
        accessorKey: "name",
        accessorFn:  row => row?.name,
        header: ({ column }) => (
            <Button variant="ghost" onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}>
                Name <ArrowUpDown className="ml-2 h-4 w-4" />
            </Button>
        ),
        cell: ({ row }) => (
            <div className="ml-4 font-medium">{row.original.name}</div>
        ),
    },
    {
        accessorKey: "createdAt",
        header: ({ column }) => (
            <Button variant="ghost" onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}>
                Created <ArrowUpDown className="ml-2 h-4 w-4" />
            </Button>
        ),
        cell: ({ row }) => (
            <div className="ml-4 text-sm text-muted-foreground">
                {row.original.createdAt ? format(new Date(row.original.createdAt), "PPP") : "—"}
            </div>
        ),
    },
    {
        // Computed column (no DB field) — use id, not accessorKey
        id: "duration",
        header: "Duration",
        cell: ({ row }) => (
            <div className="ml-4 font-mono text-sm">
                {row.original.durationSeconds != null ? `${row.original.durationSeconds}s` : "—"}
            </div>
        ),
    },
    {
        accessorKey: "status",
        header: ({ column }) => (
            <Button variant="ghost" onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}>
                Status <ArrowUpDown className="ml-2 h-4 w-4" />
            </Button>
        ),
        cell: ({ row }) => (
            <span className={cn(
                "ml-4 inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider",
                STATUS_BADGE[row.original.status] ?? "bg-muted text-muted-foreground border border-border"
            )}>
                {row.original.status}
            </span>
        ),
    },
    {
        id: "actions",
        header: "Actions",
        cell: ({ row }) => <Options item={row.original} />,
        enableHiding: false,
    },
];

export default columns;
```

### Pattern B — Factory function (needs session or other runtime props)

```tsx
export const createFeatureColumns = (session: AuthSession | null): ColumnDef<FeatureItem>[] => {
    return [
        // ... columns same as above
        {
            id: "actions",
            header: "Actions",
            cell: ({ row }) => <Options session={session} item={row.original} />,
            enableHiding: false,
        },
    ];
};
```

### Column rules

| Rule | Detail |
|---|---|
| Sortable header | `Button variant="ghost"` + `ArrowUpDown` + `column.toggleSorting(column.getIsSorted() === "asc")` |
| Cell alignment | Add `ml-4` to all cell content for consistent indent |
| Date cells | `format(new Date(value), "PPP")` from date-fns; guard with `? ... : "—"` |
| Nullable values | Render `"—"` (em-dash) when value is null/undefined |
| Status badges | `Record<string, string>` map of Tailwind classes; fallback to `"bg-muted text-muted-foreground"` |
| Computed columns | Use `id:` not `accessorKey:` |
| Actions column | Always `id: "actions"`, `enableHiding: false`, delegates to `<Options />` |
| `accessorFn` | Add alongside `accessorKey` for optional chaining: `accessorFn: row => row?.fieldName` |

---

## 4. `<feature>-table.tsx` — Client Table Component

- Always `"use client"`.
- Owns all filter/sort/page state.
- Query functions defined **inside the component** using `{ queryKey }` destructuring.
- Builds params with `URLSearchParams`.
- Updates `pageCount` and `totalElementsCount` from each API response.
- Feeds `initialData` from server props into React Query cache.

```tsx
"use client";
import { AxiosError } from "axios";
import axios from "@config/axios";
import { useState } from "react";
import { QueryKey, useQuery } from "@tanstack/react-query";
import { Search, ListRestart, Loader2 } from "lucide-react";
import {
    flexRender,
    getCoreRowModel,
    getFilteredRowModel,
    getPaginationRowModel,
    getSortedRowModel,
    PaginationState,
    SortingState,
    useReactTable,
} from "@tanstack/react-table";
import { useDebounce } from "react-use";
import { Input } from "@components/ui/input";
import { Button } from "@components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@components/ui/table";
import { TablePaginationControls } from "@components/common/table-pagination-controls";
import columns from "./columns";

type FeatureTableProps = {
    initialData:     FeatureItem[];
    totalPages:      number;
    totalElements:   number;
};

const FeatureTable = ({ initialData, totalPages, totalElements }: FeatureTableProps) => {
    // ── Pagination state ──────────────────────────────────────────────
    const [pageCount, setPageCount]                   = useState<number>(totalPages);
    const [totalElementsCount, setTotalElementsCount] = useState<number>(totalElements);
    const [pagination, setPagination]                 = useState<PaginationState>({ pageIndex: 0, pageSize: 20 });
    const [sorting, setSorting]                       = useState<SortingState>([]);

    // ── Filter state ──────────────────────────────────────────────────
    const [filter, setFilter]           = useState<string>("");
    const [globalFilter, setGlobalFilter] = useState<string>("");
    useDebounce(() => setGlobalFilter(filter), 500, [filter]);

    // ── Query function (inside component, uses queryKey destructuring) ─
    const getFeatureList = async ({ queryKey }: { queryKey: QueryKey }) => {
        const [, search, pageIndex, pageSize, sortId, sortDesc] = queryKey as [string, string, number, number, string, boolean];
        const params = new URLSearchParams();
        params.append("page", String(pageIndex ?? 0));
        params.append("size", String(pageSize ?? 20));
        if (search)  params.append("search",  search);
        if (sortId)  params.append("sortBy",  sortId);
        if (sortId)  params.append("sortDir", sortDesc ? "desc" : "asc");
        try {
            const { data } = await axios.get<PagedResponse<FeatureItem>>(`/cnc/api/feature?${params.toString()}`);
            setPageCount(data.totalPages ?? 0);
            setTotalElementsCount(data.totalElements ?? 0);
            return data.content ?? [];
        } catch (error: unknown) {
            const errorData = (error as AxiosError)?.response?.data as ErrorData;
            console.error(errorData?.message);
            return [];
        }
    };

    const { data: items = [], isLoading } = useQuery<FeatureItem[]>({
        queryKey: ["feature-list", globalFilter, pagination.pageIndex, pagination.pageSize, sorting?.at(0)?.id, sorting?.at(0)?.desc],
        queryFn:  getFeatureList,
        initialData,
        retry: 0,
    });

    // ── TanStack Table ────────────────────────────────────────────────
    const table = useReactTable({
        columns,
        data: items,
        getCoreRowModel:       getCoreRowModel(),
        getFilteredRowModel:   getFilteredRowModel(),
        getPaginationRowModel: getPaginationRowModel(),
        getSortedRowModel:     getSortedRowModel(),
        manualFiltering:  true,
        manualPagination: true,
        manualSorting:    true,
        onPaginationChange: setPagination,
        onSortingChange:    setSorting,
        pageCount,
        state: { pagination, sorting, globalFilter },
    });

    const resetFilters = () => {
        setFilter("");
        setGlobalFilter("");
        table.setPageIndex(0);
    };

    return (
        <div className="flex flex-col gap-4">
            {/* Toolbar */}
            <div className="flex flex-wrap items-center gap-2">
                <Input
                    placeholder="Search..."
                    startContent={<Search className="h-4 w-4" />}
                    className="h-9 w-60"
                    value={filter}
                    onChange={e => setFilter(e.target.value)}
                />
                <Button variant="outline" size="sm" onClick={resetFilters} className="h-9 gap-1.5 text-xs">
                    <ListRestart className="h-3.5 w-3.5" /> Reset
                </Button>
            </div>

            {/* Table */}
            <div className="w-full overflow-x-auto rounded-lg border border-border">
                <Table>
                    <TableHeader>
                        {table.getHeaderGroups().map(hg => (
                            <TableRow key={hg.id}>
                                {hg.headers.map(header => (
                                    <TableHead key={header.id}>
                                        {header.isPlaceholder ? null : flexRender(header.column.columnDef.header, header.getContext())}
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
                            table.getRowModel().rows.map(row => (
                                <TableRow key={row.id} data-state={row.getIsSelected() && "selected"}>
                                    {row.getVisibleCells().map(cell => (
                                        <TableCell key={cell.id}>
                                            {flexRender(cell.column.columnDef.cell, cell.getContext())}
                                        </TableCell>
                                    ))}
                                </TableRow>
                            ))
                        ) : (
                            <TableRow>
                                <TableCell colSpan={columns.length} className="h-24 text-center text-muted-foreground">
                                    No results.
                                </TableCell>
                            </TableRow>
                        )}
                    </TableBody>
                </Table>
            </div>

            {/* Pagination */}
            <TablePaginationControls table={table} totalElementsCount={totalElementsCount} footerHeading="Items" />
        </div>
    );
};

export default FeatureTable;
```

### Table component rules

| Rule | Detail |
|---|---|
| Never raw HTML | Never use `<table>`, `<thead>`, `<tbody>`, `<tr>`, `<th>`, `<td>` — always shadcn `Table` components |
| Search debounce | `useDebounce(() => setGlobalFilter(filter), 500, [filter])` — 500ms on all search inputs |
| Query key | Must include **every** filter, sort, and page state value so re-fetches are automatic |
| Params | Always build with `URLSearchParams`, never string concatenation |
| `initialData` | Always feed server-fetched data as `initialData` in `useQuery` |
| Manual modes | Always `manualFiltering: true`, `manualPagination: true`, `manualSorting: true` |
| Loading state | `isLoading` check renders `<Loader2>` inside a full-width `<TableCell>` |
| Empty state | `<TableCell colSpan={columns.length} className="h-24 text-center text-muted-foreground">No results.</TableCell>` |
| Row selection | Add `data-state={row.getIsSelected() && "selected"}` to `<TableRow>` |
| Page reset | Always call `table.setPageIndex(0)` when any filter changes |
| `setPageCount` / `setTotalElementsCount` | Updated inside the query function from each API response |

---

## 5. `options.tsx` — Row Actions

- Always `"use client"`.
- One `useState(false)` per dialog.
- Dialogs rendered conditionally **outside** the dropdown/button group using `&&`.
- Two accepted patterns:

### Pattern A — DropdownMenu (standard)

```tsx
"use client";
import { useState } from "react";
import { Button } from "@components/ui/button";
import { MoreHorizontal, Eye, Pencil } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@components/ui/dropdown-menu";
import ViewFeatureDialog from "./view-feature-dialog";
import UpdateFeatureDialog from "./update-feature-dialog";

type OptionsProps = {
    item: FeatureItem;
    session?: AuthSession | null;
};

const Options = ({ item, session }: OptionsProps) => {
    const [openView, setOpenView]     = useState(false);
    const [openUpdate, setOpenUpdate] = useState(false);

    const canUpdate = session?.roles?.some(role => ["ROLE_SYSTEM_ADMIN", "ROLE_ORG_ADMIN"].includes(role));

    return (
        <>
            {openView   && <ViewFeatureDialog   open={openView}   onOpenChange={setOpenView}   item={item} />}
            {openUpdate && <UpdateFeatureDialog open={openUpdate} onOpenChange={setOpenUpdate} item={item} />}

            <DropdownMenu>
                <DropdownMenuTrigger asChild>
                    <Button variant="ghost" className="h-8 w-8 cursor-pointer p-0">
                        <span className="sr-only">Open menu</span>
                        <MoreHorizontal className="h-4 w-4" />
                    </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                    <DropdownMenuLabel>Actions</DropdownMenuLabel>
                    <DropdownMenuItem onClick={() => setOpenView(true)} className="cursor-pointer gap-2">
                        <Eye className="h-4 w-4" /> View Details
                    </DropdownMenuItem>
                    {canUpdate && (
                        <DropdownMenuItem onClick={() => setOpenUpdate(true)} className="cursor-pointer gap-2">
                            <Pencil className="h-4 w-4" /> Update
                        </DropdownMenuItem>
                    )}
                </DropdownMenuContent>
            </DropdownMenu>
        </>
    );
};

export default Options;
```

### Pattern B — Inline icon buttons (when actions are always visible)

```tsx
"use client";
import { useState } from "react";
import { Button } from "@components/ui/button";
import { Eye, Check, X } from "lucide-react";

const Options = ({ item }: { item: FeatureItem }) => {
    const [openView,   setOpenView]   = useState(false);
    const [openAction, setOpenAction] = useState(false);
    const isPending = item.status === "PENDING";

    return (
        <>
            {openView   && <ViewDialog   open={openView}   onOpenChange={setOpenView}   item={item} />}
            {openAction && <ActionDialog open={openAction} onOpenChange={setOpenAction} item={item} />}

            <div className="flex items-center gap-1">
                <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setOpenView(true)}>
                    <Eye className="h-4 w-4" />
                </Button>
                {isPending && (
                    <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive hover:text-destructive" onClick={() => setOpenAction(true)}>
                        <X className="h-4 w-4" />
                    </Button>
                )}
            </div>
        </>
    );
};

export default Options;
```

---

## 6. `index.ts` — Barrel Exports

```ts
// Import with default import, re-export as named export
import FeatureTable   from "./feature-table";
import columns        from "./columns";
import Options        from "./options";

export { FeatureTable, columns, Options };
```

- Only export what is used outside the folder.
- Internal-only helpers (dialogs used only inside `options.tsx`) do not need to be exported.

---

## 7. Required `useReactTable` Config

Always include all four row model getters and all three manual flags:

```ts
const table = useReactTable({
    columns,
    data,
    getCoreRowModel:       getCoreRowModel(),
    getFilteredRowModel:   getFilteredRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    getSortedRowModel:     getSortedRowModel(),
    manualFiltering:  true,
    manualPagination: true,
    manualSorting:    true,
    onPaginationChange: setPagination,
    onSortingChange:    setSorting,
    pageCount,
    state: { pagination, sorting, globalFilter },
});
```

---

## 8. Date Filter APIs

For APIs supporting date filters, always use:

- `fromDate` / `toDate` as `Date | undefined` state
- Format before appending: `format(date, "yyyy-MM-dd")`
- Always reset `pageIndex` to `0` when date filters change

```ts
const fromStr = fromDate ? format(fromDate, "yyyy-MM-dd") : "";
const toStr   = toDate   ? format(toDate,   "yyyy-MM-dd") : "";

// In URLSearchParams:
if (fromStr) params.append("from", fromStr);
if (toStr)   params.append("to",   toStr);
```

---

## 9. Canonical Reference Files

| File | Location |
|---|---|
| `columns.tsx` | `cnc-frontend/app/(private)/event-history/components/columns.tsx` |
| `<feature>-table.tsx` | `cnc-frontend/app/(private)/event-history/components/event-history-table.tsx` |
| `page.tsx` | `cnc-frontend/app/(private)/event-history/page.tsx` |
| `columns.tsx` (factory) | `frontend-service/app/(private)/leaves-holidays/leave-requests/components/leave-requests-table-columns.tsx` |
| `<feature>-table.tsx` (full filters) | `frontend-service/app/(private)/leaves-holidays/leave-requests/components/leave-requests-table.tsx` |
| `options.tsx` (icon buttons) | `frontend-service/app/(private)/leaves-holidays/leave-requests/components/options.tsx` |