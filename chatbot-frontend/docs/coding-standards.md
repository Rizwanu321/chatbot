# Coding Standards & Patterns — CMS Frontend Service

This document captures the exact coding conventions used in this Next.js project. Use it as a reference when building new features or starting a new project with the same stack.

---

## Table of Contents

1. [Tech Stack](#1-tech-stack)
2. [Project Structure](#2-project-structure)
3. [Path Aliases & Imports](#3-path-aliases--imports)
4. [TypeScript Types & Declaration Files](#4-typescript-types--declaration-files)
5. [Server-Side Page (page.tsx)](#5-server-side-page-pagetsx)
6. [Schemas (Zod Validation)](#6-schemas-zod-validation)
7. [Column Definitions (TanStack Table)](#7-column-definitions-tanstack-table)
8. [Table Components (Client-Side)](#8-table-components-client-side)
9. [Dialog Boxes — Layout & Structure](#9-dialog-boxes--layout--structure)
10. [Form Handling (react-hook-form + Zod)](#10-form-handling-react-hook-form--zod)
11. [Client-Side API Calls (useQuery + useMutation)](#11-client-side-api-calls-usequery--usemutation)
12. [Options / Actions Dropdown (Row Actions)](#12-options--actions-dropdown-row-actions)
13. [Constants & Data Files](#13-constants--data-files)
14. [Index Barrel Exports](#14-index-barrel-exports)
15. [Pagination Controls](#15-pagination-controls)
16. [Session & Auth Helpers (Server)](#16-session--auth-helpers-server)
17. [Axios Config](#17-axios-config)
18. [Role-Based Rendering](#18-role-based-rendering)

---

## 1. Tech Stack

| Layer | Library |
|---|---|
| Framework | Next.js 15+ (App Router) |
| Language | TypeScript 5 |
| Styling | Tailwind CSS v4 |
| UI Components | shadcn/ui (Radix UI primitives) |
| Icons | lucide-react |
| Data Tables | @tanstack/react-table v8 |
| Server State | @tanstack/react-query v5 |
| HTTP Client | axios (custom instance at `@config/axios`) |
| Forms | react-hook-form + @hookform/resolvers |
| Validation | Zod v4 + validator.js |
| Date Utils | date-fns |
| Toasts | sonner (via `@/components/ui/toaster`) |
| Global State | zustand |
| Auth | Cookie-based JWT (`JWT_TOKEN`, `REFRESH_TOKEN`) |

---

## 2. Project Structure

```
/
├── app/
│   ├── (auth)/                   # Public auth pages (login, register, etc.)
│   │   └── auth/
│   └── (private)/                # Protected pages (all require session)
│       ├── attendance/
│       │   ├── components/
│       │   │   ├── columns.tsx
│       │   │   ├── attendance-table.tsx
│       │   │   ├── export-dialog.tsx
│       │   │   └── index.ts
│       │   └── page.tsx          ← Server Component
│       ├── organization/
│       │   ├── department/
│       │   │   ├── components/
│       │   │   │   ├── columns.tsx
│       │   │   │   ├── departments-list.tsx
│       │   │   │   ├── create-department-dialog.tsx
│       │   │   │   ├── update-department-dialog.tsx
│       │   │   │   ├── view-department-dialog.tsx
│       │   │   │   ├── options.tsx
│       │   │   │   └── index.ts
│       │   │   └── page.tsx
│       └── layout.tsx
├── components/
│   ├── common/                   # Shared layout components
│   │   ├── table-pagination-controls.tsx
│   │   ├── navbar.tsx
│   │   └── sidebar.tsx
│   └── ui/                       # shadcn/ui primitives
├── schemas/                      # All Zod schemas (one file per domain)
│   ├── department.ts
│   ├── branch.ts
│   └── index.ts
├── types/                        # Global TypeScript .d.ts files (one per entity)
│   ├── Department.d.ts
│   ├── AuthSession.d.ts
│   └── ...
├── data/                         # Static constants, role arrays, enums
│   ├── roles.ts
│   ├── index.ts                  ← re-exports everything
│   └── ...
├── lib/                          # Server helpers and utility functions
│   ├── getToken.ts
│   ├── getRefreshToken.ts
│   ├── getServerSession.ts
│   └── ...
├── config/
│   └── axios.ts                  # Axios instance
├── hooks/                        # Custom React hooks
├── stores/                       # Zustand stores
└── providers/                    # React context providers
```

**Rules:**
- Every feature lives under `app/(private)/<feature-name>/`
- Each feature folder has a `components/` subfolder and a `page.tsx`
- `page.tsx` is always a **Server Component** (no `"use client"`)
- All reusable client components go inside `components/`
- Every `components/` folder has an `index.ts` barrel file

---

## 3. Path Aliases & Imports

`tsconfig.json` maps `@*` → `./*`, meaning every path from the project root can be imported with `@`.

```json
"paths": {
  "@*": ["./*"]
}
```

### Import conventions (used consistently throughout the project)

```typescript
// UI components
import { Button } from "@components/ui/button";
import { Input } from "@/components/ui/input";      // both @/ and @ work

// Config
import axios from "@config/axios";

// Schemas
import { CreateDepartmentSchema } from "@schemas/department";

// Data constants
import { ADMIN_ROLES, MANAGER_ROLES } from "@data";

// Lib helpers
import { getToken } from "@lib/getToken";
import getServerSession from "@lib/getServerSession";
import { getRefreshToken } from "@lib/getRefreshToken";

// Types are global — no import needed (declared in /types/*.d.ts)
```

### Import order inside a file

1. `"use client"` directive (if needed) — must be **first line**
2. React / Next.js imports
3. Third-party libraries (axios, zod, react-hook-form, @tanstack/*, date-fns, lucide-react)
4. Internal UI components (`@components/ui/*`, `@components/common/*`)
5. Internal schemas (`@schemas/*`)
6. Internal data/constants (`@data`)
7. Internal lib/config (`@lib/*`, `@config/*`)
8. Relative imports from the same feature (`./some-component`)

---

## 4. TypeScript Types & Declaration Files

All shared types live in `/types/` as `.d.ts` files — **one file per entity**. They are globally available (no import needed).

```typescript
// types/Department.d.ts
type Department = {
    uuid: string;
    organizationUuid: string;
    branchUuid: string;
    branchUuids: string[];
    departmentName: string;
    description: string;
    createdAt: string;
};
```

```typescript
// types/AuthSession.d.ts
type AuthSession = {
    uuid: string | null;
    avatarUrl: string | null;
    name: string | null;
    email: string | null;
    contactNo: string | null;
    roles: string[];
    token: string | null;
};
```

```typescript
// types/SelectType.d.ts  (used for Combobox options)
type SelectType = {
    uuid: string;
    value: string;
    label: string;
};
```

**Rules:**
- Use `type` (not `interface`) for all entity shapes
- Optional fields use `?` or `| null` — not both
- Arrays declared as `string[]` not `Array<string>`
- All type files are `.d.ts` so they are ambient (no import/export needed)

---

## 5. Server-Side Page (page.tsx)

`page.tsx` is always an `async` Server Component. It:
1. Calls `getServerSession()` to get the decoded JWT
2. Makes server-side API calls with `getToken()` + `getRefreshToken()` in the cookie header
3. Passes the fetched data as props to client components

### Pattern

```typescript
// app/(private)/organization/department/page.tsx
import axios from "@config/axios";
import { AxiosError } from "axios";
import { getToken } from "@lib/getToken";
import getServerSession from "@lib/getServerSession";
import { getRefreshToken } from "@lib/getRefreshToken";
import DepartmentList from "./components/departments-list";
import { createDepartmentsColumns } from "./components/columns";
import { ADMIN_ROLES, MANAGER_ROLES, STAFF_ROLES } from "@data";

const DepartmentPage = async () => {
    const session = await getServerSession();
    const isAdmin = ADMIN_ROLES.some((role: string) => session?.roles?.includes(role));

    if (isAdmin) {
        const organizations = await getOrganizations();
        const { content: allBranches, totalPages, totalElements } = await getAllBranches();

        return (
            <section className="flex h-full min-h-[calc(100vh-4rem)] w-full flex-col items-center gap-2 p-5">
                <DepartmentList
                    isAdmin={isAdmin}
                    session={session}
                    totalPages={totalPages}
                    totalElements={totalElements}
                    columns={createDepartmentsColumns}
                    branches={allBranches}
                />
            </section>
        );
    }
    // ... other role checks
};

export default DepartmentPage;

// ─── Server-side data-fetching functions (defined at the bottom of the same file) ───

const getOrganizations = async () => {
    const token = await getToken();
    const refreshToken = await getRefreshToken();
    try {
        const response = await axios.get(`/hospital-management/api/organizations/all`, {
            headers: { cookie: `JWT_TOKEN=${token};REFRESH_TOKEN=${refreshToken}` },
        });
        return response?.data?.content || [];
    } catch (error: unknown) {
        const errorData = (error as AxiosError)?.response?.data as ErrorData;
        console.error(errorData?.message);
        return [];
    }
};

const getAllBranches = async () => {
    const token = await getToken();
    const refreshToken = await getRefreshToken();
    try {
        const response = await axios.get(`/hospital-management/api/branch/all?page=0&size=10`, {
            headers: { cookie: `JWT_TOKEN=${token};REFRESH_TOKEN=${refreshToken}` },
        });
        const { content, totalPages, totalElements } = response?.data;
        return { content: content || [], totalPages: totalPages ?? 0, totalElements: totalElements ?? 0 };
    } catch (error: unknown) {
        const errorData = (error as AxiosError)?.response?.data as ErrorData;
        console.error(errorData?.message);
        return { content: [] as Branch[], totalPages: 0, totalElements: 0 };
    }
};
```

### Rules for page.tsx

- No `"use client"` — always a Server Component
- Data-fetching functions are **plain `async` functions defined at the bottom** of the same file (not in a separate actions file)
- Every fetch function calls `getToken()` and `getRefreshToken()` and passes them as cookie headers
- Error handling uses `try/catch` returning safe defaults (empty array / empty object)
- Role checks are done with `.some(role => session?.roles?.includes(role))` against constants from `@data`
- Initial data is passed as props directly from the server function result
- Empty state shown inline (`return <section>...</section>`) when data is missing

---

## 6. Schemas (Zod Validation)

All schemas live in `/schemas/` — one file per feature domain. Each file exports named schemas.

```typescript
// schemas/department.ts
import { z } from "zod";
import { isAlphanumeric } from "validator";

export const CreateDepartmentSchema = z.object({
    organizationUuid: z.string().min(1, "This field is required!"),
    branchUuids: z.array(z.string()).min(1, "At least one branch is required!"),
    departmentName: z
        .string()
        .min(3, "Should contain min of 3 character!")
        .max(50, "Should contain max of 50 characters!")
        .refine(data => isAlphanumeric(data, "en-US", { ignore: " ,-" }), "Invalid characters found!"),
    description: z
        .string()
        .min(3, "Should contain min of 3 character!")
        .max(150, "Should contain max of 150 characters!")
        .refine(data => isAlphanumeric(data, "en-US", { ignore: " ,-" }), "Invalid characters found!"),
});

export const UpdateDepartmentSchema = z.object({
    // same shape as Create — defined separately so each can diverge later
    organizationUuid: z.string().min(1, "This field is required!"),
    branchUuids: z.array(z.string()).min(1, "At least one branch is required!"),
    departmentName: z
        .string()
        .min(3, "Should contain min of 3 character!")
        .max(50, "Should contain max of 50 characters!")
        .refine(data => isAlphanumeric(data, "en-US", { ignore: " ,-" }), "Invalid characters found!"),
    description: z
        .string()
        .min(3, "Should contain min of 3 character!")
        .max(150, "Should contain max of 150 characters!")
        .refine(data => isAlphanumeric(data, "en-US", { ignore: " ,-" }), "Invalid characters found!"),
});
```

### Schema naming convention

| Purpose | Schema Name |
|---|---|
| Create form | `Create<Entity>Schema` |
| Update/Edit form | `Update<Entity>Schema` |
| Export dialog | `Export<Feature>Schema` |
| Approve/Reject action | `Approve<Entity>Schema`, `Reject<Entity>Schema` |

### Rules

- Always use `validator.js` functions (`.refine(...)`) for character-level validation
- Required string fields: `z.string().min(1, "This field is required!")`
- Optional string fields: `.optional()` — add `.refine()` to handle empty string edge cases
- Array fields: `z.array(z.string()).min(1, "At least one X is required!")`
- Phone numbers: use `isValidNumber` from `@lib/contactValidator`
- Create and Update schemas are separate exports in the same file

---

## 7. Column Definitions (TanStack Table)

Column files are named `columns.tsx` and placed inside `components/`. They always start with `"use client"`.

### Pattern A — Simple default export (array)

Used when columns don't need session/props.

```typescript
// components/columns.tsx
"use client";
import { ColumnDef } from "@tanstack/react-table";
import { Button } from "@components/ui/button";
import { ArrowUpDown } from "lucide-react";

const columns: ColumnDef<AttendanceTracking>[] = [
    {
        accessorKey: "userName",
        accessorFn: row => row?.userName,
        cell: ({ getValue }) => <div className="ml-4">{getValue<string>()}</div>,
        header: ({ column }) => (
            <Button variant="ghost" onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}>
                Name <ArrowUpDown className="h-4 w-4" />
            </Button>
        ),
    },
    {
        id: "status",
        header: ({ column }) => (
            <Button variant="ghost" onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}>
                Status <ArrowUpDown className="h-4 w-4" />
            </Button>
        ),
        cell: ({ row }) => {
            const status = row.original.status;
            // render status badge
            return <div className="ml-4">{status}</div>;
        },
    },
    // computed column (no accessorKey)
    {
        id: "totalHours",
        header: () => <Button variant="ghost">Total Hours</Button>,
        cell: ({ row }) => {
            const { checkInTime, checkOutTime } = row.original;
            return <span className="ml-4">{/* computed value */}</span>;
        },
    },
];

export default columns;
```

### Pattern B — Factory function (needs session or other params)

Used when the column needs to conditionally render actions based on role.

```typescript
// components/columns.tsx
"use client";
import { ColumnDef } from "@tanstack/react-table";
import { ArrowUpDown } from "lucide-react";
import { Button } from "@components/ui/button";
import Options from "./options";
import { format } from "date-fns";

export const createDepartmentsColumns = (session: AuthSession | null): ColumnDef<Department>[] => {
    return [
        {
            accessorKey: "departmentName",
            header: ({ column }) => (
                <Button variant="ghost" onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}>
                    Department Name
                    <ArrowUpDown className="ml-2 h-4 w-4" />
                </Button>
            ),
            cell: ({ row }) => (
                <div className="ml-3 font-medium">{row.getValue("departmentName")}</div>
            ),
        },
        {
            accessorKey: "createdAt",
            header: ({ column }) => (
                <Button variant="ghost" onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}>
                    Created Date
                    <ArrowUpDown className="ml-2 h-4 w-4" />
                </Button>
            ),
            cell: ({ row }) => (
                <div className="ml-3 text-sm">
                    {row?.original?.createdAt ? format(new Date(row?.original?.createdAt), "PPP") : "-"}
                </div>
            ),
        },
        {
            id: "actions",
            header: "Actions",
            cell: ({ row }) => <Options session={session} department={row.original} />,
            enableHiding: false,
        },
    ];
};
```

### Column rules

- Sortable columns use `ArrowUpDown` icon from lucide-react inside a `ghost` Button
- Sort toggle: `column.toggleSorting(column.getIsSorted() === "asc")`
- Cell values get `ml-4` margin for alignment
- The `actions` column always has `id: "actions"`, `enableHiding: false`, and delegates to `<Options />`
- Date columns use `format(new Date(value), "PPP")` from date-fns
- Computed columns (no DB field) use `id:` not `accessorKey:`
- Status columns use a local `Record<string, { text: string; dot: string }>` map for color classes

---

## 8. Table Components (Client-Side)

Table client components are named `<feature>-table.tsx` or `<feature>-list.tsx`.

```typescript
"use client";
import axios from "@config/axios";
import { AxiosError } from "axios";
import { useState } from "react";
import { Button } from "@components/ui/button";
import { Input } from "@components/ui/input";
import { QueryKey, useQuery } from "@tanstack/react-query";
import { Search, ListRestart } from "lucide-react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@components/ui/table";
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
import { TablePaginationControls } from "@components/common/table-pagination-controls";
import { columns } from ".";

// ─── Props type ───────────────────────────────────────────
type AttendanceTableProps = {
    attendanceData: AttendanceTracking[];   // initial data from server
    totalPages: number;
    orgUuid: string;
    totalElements: number;
};

const AttendanceTable = ({ attendanceData, totalPages, orgUuid, totalElements }: AttendanceTableProps) => {
    // ─── State ────────────────────────────────────────────
    const [pageCount, setPageCount] = useState<number>(totalPages);
    const [totalElementsCount, setTotalElementsCount] = useState<number>(totalElements);
    const [pagination, setPagination] = useState<PaginationState>({ pageIndex: 0, pageSize: 10 });
    const [sorting, setSorting] = useState<SortingState>([]);
    const [filter, setFilter] = useState<string>("");
    const [globalFilter, setGlobalFilter] = useState<string>(filter);
    useDebounce(() => setGlobalFilter(filter), 500, [filter]);  // debounce search input

    // ─── API fetch function ───────────────────────────────
    const getAllAttendanceDetails = async ({ queryKey }: { queryKey: QueryKey }) => {
        const [, search, page, sort, desc] = queryKey;
        const sortDir = desc === true ? "DESC" : desc === false ? "ASC" : "DESC";
        if (!orgUuid) return [];
        try {
            const response = await axios.get(
                `/hospital-management/api/attendance?organizationUuid=${orgUuid}&size=10&${page ? `page=${page}&` : "page=0&"}${search ? `search=${search}&` : ""}${sort ? `sortBy=${sort}&` : ""}${sortDir ? `sortDir=${sortDir}` : ""}`
            );
            setPageCount(response?.data?.totalPages ?? 0);
            setTotalElementsCount(response?.data?.totalElements ?? 0);
            return (response?.data?.content ?? []) as AttendanceTracking[];
        } catch (error: unknown) {
            const errorData = (error as AxiosError)?.response?.data as ErrorData;
            console.error(errorData?.message);
            return [];
        }
    };

    // ─── useQuery ─────────────────────────────────────────
    const { data: attendanceDetails = [] } = useQuery<AttendanceTracking[]>({
        queryKey: ["attendance-data", globalFilter, pagination?.pageIndex, sorting?.at(0)?.id, sorting?.at(0)?.desc],
        queryFn: getAllAttendanceDetails,
        initialData: attendanceData,   // server data used as initial cache
        enabled: !!orgUuid,
        retry: 0,
    });

    // ─── useReactTable ────────────────────────────────────
    const table = useReactTable({
        columns,
        data: attendanceDetails,
        getCoreRowModel: getCoreRowModel(),
        getFilteredRowModel: getFilteredRowModel(),
        getPaginationRowModel: getPaginationRowModel(),
        getSortedRowModel: getSortedRowModel(),
        manualFiltering: true,   // server-side filtering
        manualPagination: true,  // server-side pagination
        manualSorting: true,     // server-side sorting
        onPaginationChange: setPagination,
        onSortingChange: setSorting,
        onGlobalFilterChange: setGlobalFilter,
        sortDescFirst: false,
        pageCount,
        state: { pagination, sorting, globalFilter },
    });

    const resetFilters = () => {
        setFilter("");
        setGlobalFilter("");
    };

    return (
        <>
            {/* Toolbar */}
            <div className="flex flex-row items-center justify-between">
                <h2 className="py-4 text-lg font-semibold">Attendance</h2>
                <div className="flex justify-end gap-2">
                    <Input
                        className="bg-card h-10 lg:w-96"
                        onChange={e => setFilter(e.target.value)}
                        startContent={<Search size={16} />}
                        placeholder="Search..."
                        value={filter}
                    />
                    <Button variant="outline" onClick={resetFilters} className="text-xs">
                        <ListRestart size={16} /> Reset
                    </Button>
                </div>
            </div>

            {/* Table */}
            <div className="w-full flex-1 rounded-md border">
                <Table>
                    <TableHeader>
                        {table.getHeaderGroups().map(headerGroup => (
                            <TableRow key={headerGroup.id}>
                                {headerGroup.headers.map(header => (
                                    <TableHead key={header.id}>
                                        {header.isPlaceholder ? null : flexRender(header.column.columnDef.header, header.getContext())}
                                    </TableHead>
                                ))}
                            </TableRow>
                        ))}
                    </TableHeader>
                    <TableBody>
                        {table.getRowModel().rows?.length ? (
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
                                <TableCell colSpan={columns.length} className="text-destructive h-24 text-center">
                                    No results!
                                </TableCell>
                            </TableRow>
                        )}
                    </TableBody>
                </Table>
            </div>

            {/* Pagination */}
            <TablePaginationControls table={table} totalElementsCount={totalElementsCount} footerHeading="Attendance" />
        </>
    );
};

export default AttendanceTable;
```

### Table rules

- Always `"use client"`
- Props include `initialData` (from server), `totalPages`, `totalElements`, and any filter UUIDs
- `useDebounce(() => setGlobalFilter(filter), 500, [filter])` — debounce all search inputs by 500ms
- `queryKey` array includes all filter/sort/page state so re-fetches happen automatically
- `initialData: serverData` feeds server-fetched data into React Query's cache as the starting value
- Always `manualFiltering: true`, `manualPagination: true`, `manualSorting: true`
- Loading state: show a `<Loader2 className="animate-spin" />` inside the table body `<TableCell>`
- Empty state: `<TableCell colSpan={columns.length} className="h-24 text-center">No results.</TableCell>`
- Use `URLSearchParams` for building query strings when there are many optional params

---

## 9. Dialog Boxes — Layout & Structure

All dialogs use the shadcn/ui `<Dialog>` primitive. The structure is always:

```
Dialog
└── DialogContent  (className="max-w-3xl" for forms, default for simple confirmations)
    ├── DialogHeader
    │   ├── DialogTitle      ← action name ("Create Department")
    │   └── DialogDescription ← helper text ("Fill in the details below.")
    ├── Form (react-hook-form)
    │   └── form#<id>
    │       └── ScrollArea className="max-h-96 w-full"
    │           └── div.grid.grid-cols-2.gap-4.p-4
    │               └── FormField (repeated per field)
    └── DialogFooter
        ├── Button variant="outline"  ← Cancel
        └── Button variant="gradient" ← Submit action
```

### Create Dialog

```typescript
"use client";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Form, FormItem, FormField, FormLabel, FormControl, FormMessage } from "@/components/ui/form";
import { ScrollArea } from "@components/ui/scroll-area";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { X, Plus } from "lucide-react";

type CreateXxxDialogProps = {
    open: boolean;
    setOpen: (open: boolean) => void;
    // pass any initial select options as props (from server)
    organizations?: SelectType[];
};

const CreateXxxDialog = ({ open, setOpen, organizations = [] }: CreateXxxDialogProps) => {
    const [onAddToast, setOnAddToast] = useState<string | number>();
    const queryClient = useQueryClient();

    const form = useForm<z.infer<typeof CreateXxxSchema>>({
        resolver: zodResolver(CreateXxxSchema),
        defaultValues: { fieldName: "" },
    });

    const createXxx = async (values: z.infer<typeof CreateXxxSchema>) => {
        setOnAddToast(toast.loading("Loading...", { description: "Please wait..." }));
        return await axios.post("/hospital-management/api/xxx/create", { ...values });
    };

    const { mutate, isPending } = useMutation({
        mutationFn: createXxx,
        onSuccess: () => {
            toast.success("Success!", { id: onAddToast, description: "Created successfully!" });
            queryClient.refetchQueries({ queryKey: ["xxx-list"] });
            form.reset();
            setOpen(false);
        },
        onError: (error: unknown) => {
            const errorData = (error as AxiosError)?.response?.data as ErrorData;
            toast.error("Error!", { id: onAddToast, description: errorData?.message ?? "An error occurred!" });
        },
    });

    return (
        <Dialog open={open} onOpenChange={setOpen} aria-hidden={!open}>
            <DialogContent onOpenAutoFocus={event => event.preventDefault()} aria-label="Create Xxx Dialog" className="max-w-3xl">
                <DialogHeader>
                    <DialogTitle>Create Xxx</DialogTitle>
                    <DialogDescription>Create a new Xxx by filling in the details below.</DialogDescription>
                </DialogHeader>

                <Form {...form}>
                    <form id="create-xxx-form" onSubmit={form.handleSubmit(values => mutate(values))} className="flex w-full flex-1 flex-col items-center justify-between gap-5">
                        <ScrollArea className="max-h-96 w-full">
                            <div className="grid grid-cols-2 gap-4 p-4">
                                <FormField
                                    control={form.control}
                                    name="fieldName"
                                    render={({ field }) => (
                                        <FormItem className="col-span-2">
                                            <FormLabel>
                                                Field Name <span className="text-destructive">*</span>
                                            </FormLabel>
                                            <FormControl>
                                                <Input placeholder="Enter field name" {...field} />
                                            </FormControl>
                                            <FormMessage />
                                        </FormItem>
                                    )}
                                />
                            </div>
                        </ScrollArea>
                    </form>
                </Form>

                <DialogFooter>
                    <Button disabled={isPending} type="button" variant="outline" onClick={() => setOpen(false)} className="cursor-pointer">
                        <X size={20} /> Cancel
                    </Button>
                    <Button disabled={isPending} type="submit" variant="gradient" form="create-xxx-form" className="text-card cursor-pointer">
                        <Plus size={20} /> Create
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
};
export default CreateXxxDialog;
```

### Update Dialog

Same as Create but:
- Uses `UpdateXxxSchema`
- Pre-fills `defaultValues` from the passed `entity` prop
- Uses `axios.put(...)` instead of `axios.post(...)`
- Submit button shows `<Pencil size={20} />` icon + "Update" label

### View Dialog (read-only)

```typescript
<Dialog open={openDialog} onOpenChange={setOpenDialog}>
    <DialogContent onOpenAutoFocus={event => event.preventDefault()}>
        <DialogHeader>
            <DialogTitle>View Xxx</DialogTitle>
            <DialogDescription>View Xxx details</DialogDescription>
        </DialogHeader>
        <ScrollArea className="max-h-96 w-full">
            <div className="flex flex-col gap-4">
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    {entity?.fieldName && (
                        <div className="flex w-full gap-2">
                            <IconComponent className="text-primary shrink-0" size={20} />
                            <div className="flex w-full flex-col">
                                <h1 className="text-muted-foreground text-xs">Field Label</h1>
                                <p className="text-sm font-medium break-all">{entity?.fieldName}</p>
                            </div>
                        </div>
                    )}
                </div>
            </div>
        </ScrollArea>
    </DialogContent>
</Dialog>
```

### Confirm Action Dialog (approve/reject)

```typescript
<Dialog open={open} onOpenChange={handleOpenChange}>
    <DialogContent>
        <DialogHeader>
            <DialogTitle>Approve Leave Request</DialogTitle>
            <DialogDescription>Are you sure you want to approve this leave request?</DialogDescription>
        </DialogHeader>
        <Form {...form}>
            <form onSubmit={form.handleSubmit(values => mutate(values))} className="space-y-4">
                {/* single textarea for comments */}
                <FormField ... />
                <DialogFooter>
                    <Button type="button" variant="outline" onClick={() => handleOpenChange(false)}>Cancel</Button>
                    <Button type="submit" variant="gradient" disabled={isPending}>
                        {isPending ? <><Loader2 className="h-4 w-4 animate-spin" /> Processing...</> : <><Check className="h-4 w-4" /> Yes, Approve</>}
                    </Button>
                </DialogFooter>
            </form>
        </Form>
    </DialogContent>
</Dialog>
```

### Dialog rules

- Always `onOpenAutoFocus={event => event.preventDefault()}` to prevent auto-focus on open
- Always `aria-hidden={!open}` and `aria-label="..."` on `DialogContent`
- Form `id` matches the `form` attribute on the submit `Button` (allows button outside `<form>`)
- Required fields shown with `<span className="text-destructive">*</span>` after label text
- Cancel button: `variant="outline"` with `<X size={20} />`
- Submit button: `variant="gradient"` with relevant icon + action word
- Both buttons get `disabled={isPending}` and `className="cursor-pointer"`
- Dialogs rendered conditionally: `{openXxx && <XxxDialog open={openXxx} setOpen={setOpenXxx} />}`

---

## 10. Form Handling (react-hook-form + Zod)

```typescript
// 1. Import
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { CreateXxxSchema } from "@schemas/xxx";

// 2. Initialize
const form = useForm<z.infer<typeof CreateXxxSchema>>({
    resolver: zodResolver(CreateXxxSchema),
    defaultValues: {
        fieldName: "",
        selectField: "",
        arrayField: [],
    },
    mode: "onTouched",  // validate on blur (used in update dialogs)
});

// 3. Wrap JSX
<Form {...form}>
    <form id="form-id" onSubmit={form.handleSubmit(values => mutate(values))}>
        <FormField
            control={form.control}
            name="fieldName"
            render={({ field }) => (
                <FormItem className="col-span-2">
                    <FormLabel>Label <span className="text-destructive">*</span></FormLabel>
                    <FormControl>
                        <Input placeholder="..." {...field} />
                    </FormControl>
                    <FormMessage />
                </FormItem>
            )}
        />
    </form>
</Form>

// 4. Reset after success
form.reset();          // in useMutation onSuccess
form.reset(defaults);  // to reset to specific values
form.clearErrors();    // standalone errors clear
```

### Form field components

| Use case | Component |
|---|---|
| Text input | `<Input {...field} />` |
| Multi-line text | `<Textarea {...field} rows={3} />` |
| Single select (searchable) | `<Combobox options={...} {...field} />` |
| Multi select | `<Combobox multiple={true} isSelectAllRequired={true} options={...} value={field.value} onChange={...} />` |
| Native dropdown | `<Select>` + `<SelectTrigger>` + `<SelectContent>` |

---

## 11. Client-Side API Calls (useQuery + useMutation)

### useQuery pattern

```typescript
// The fetch function takes { queryKey } as argument
const getItems = async ({ queryKey }: { queryKey: QueryKey }) => {
    const [, search, page, sortBy, sortDir] = queryKey as [string, string, number, string, string];
    try {
        const params = new URLSearchParams();
        if (search) params.append("search", search);
        params.append("page", page?.toString() || "0");
        params.append("size", "10");
        if (sortBy) params.append("sortBy", sortBy);
        if (sortDir) params.append("sortDir", sortDir);

        const response = await axios.get(`/hospital-management/api/items?${params.toString()}`);
        setPageCount(response?.data?.totalPages ?? 0);
        setTotalElementsCount(response?.data?.totalElements ?? 0);
        return response?.data?.content as Item[];
    } catch (error: unknown) {
        const errorData = (error as AxiosError)?.response?.data as ErrorData;
        console.error(errorData?.message);
        return [];
    }
};

const { data: items = [], isFetching } = useQuery<Item[]>({
    queryKey: ["items", globalFilter, pagination.pageIndex, sorting?.at(0)?.id, sorting?.at(0)?.desc],
    queryFn: getItems,
    initialData: serverItems,  // from server props
    enabled: !!someRequiredParam,
    retry: 0,
});
```

### useMutation pattern

```typescript
const createItem = async (values: z.infer<typeof CreateItemSchema>) => {
    setOnAddToast(toast.loading("Loading...", { description: "Please wait..." }));
    return await axios.post("/hospital-management/api/items/create", {
        field1: values.field1,
        field2: values.field2,
    });
};

const { mutate, isPending } = useMutation({
    mutationFn: createItem,
    onSuccess: () => {
        toast.success("Success!", { id: onAddToast, description: "Created successfully!" });
        queryClient.refetchQueries({ queryKey: ["items"] });
        form.reset();
        setOpen(false);
    },
    onError: (error: unknown) => {
        const errorData = (error as AxiosError)?.response?.data as ErrorData;
        toast.error("Error!", { id: onAddToast, description: errorData?.message ?? "An error occurred!" });
    },
});

// Trigger
<form onSubmit={form.handleSubmit(values => mutate(values))}>
```

### API call rules

- Client components use the shared axios instance from `@config/axios` (no cookie header needed — credentials handled by `withCredentials: true`)
- Server components pass `{ headers: { cookie: \`JWT_TOKEN=${token};REFRESH_TOKEN=${refreshToken}\` } }`
- Always destructure `(error as AxiosError)?.response?.data as ErrorData` for error messages
- Toast: show `toast.loading(...)` in mutation function; update with same `id` in `onSuccess`/`onError`
- After mutation success: call `queryClient.refetchQueries({ queryKey: [...] })` for all affected lists
- `retry: 0` on all queries — do not auto-retry failed requests

---

## 12. Options / Actions Dropdown (Row Actions)

Row-level action menus are extracted into a dedicated `options.tsx` component.

```typescript
// components/options.tsx
"use client";
import { Button } from "@components/ui/button";
import { Eye, MoreHorizontal, Pencil } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@components/ui/dropdown-menu";
import { useState } from "react";

type OptionsProps = {
    session: AuthSession | null;
    entity: EntityType;
};

const Options = ({ session, entity }: OptionsProps) => {
    const [openViewDialog, setOpenViewDialog] = useState(false);
    const [openUpdateDialog, setOpenUpdateDialog] = useState(false);

    // Role-based permission check
    const canUpdate = session?.roles?.some(role =>
        ["ROLE_SYSTEM_ADMIN", "ROLE_ORG_ADMIN", "ROLE_BRANCH_MANAGER"].includes(role)
    );

    return (
        <>
            {openViewDialog && <ViewEntityDialog openDialog={openViewDialog} setOpenDialog={setOpenViewDialog} entity={entity} />}
            {openUpdateDialog && <UpdateEntityDialog open={openUpdateDialog} setOpen={setOpenUpdateDialog} entity={entity} />}

            <DropdownMenu>
                <DropdownMenuTrigger asChild>
                    <Button variant="ghost" className="h-8 w-8 cursor-pointer p-0">
                        <span className="sr-only">Open menu</span>
                        <MoreHorizontal className="h-4 w-4" />
                    </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                    <DropdownMenuLabel>Actions</DropdownMenuLabel>
                    <DropdownMenuItem onClick={() => setOpenViewDialog(true)} className="cursor-pointer gap-2">
                        <Eye className="h-4 w-4" /> View Details
                    </DropdownMenuItem>
                    {canUpdate && (
                        <DropdownMenuItem onClick={() => setOpenUpdateDialog(true)} className="cursor-pointer gap-2">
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

### Rules

- Dialogs rendered conditionally with `&&` to avoid mounting unmounted dialogs
- Role check done inline in the component using `session?.roles?.some(...)`
- `DropdownMenuTrigger` always wraps a `ghost` button with `h-8 w-8 p-0`
- `<span className="sr-only">Open menu</span>` for accessibility
- Each `DropdownMenuItem` has `cursor-pointer gap-2` and an icon

---

## 13. Constants & Data Files

All static data lives in `/data/`. Each domain gets its own file and everything is re-exported from `index.ts`.

```typescript
// data/index.ts
export const APP_NAME = "Ajinda";
export const ADMIN_ROLES = ["ROLE_SYSTEM_ADMIN", "ROLE_TECH_ADMIN", "ROLE_ORG_ADMIN"];
export const MANAGER_ROLES = ["ROLE_SITE_MANAGER", "ROLE_BRANCH_MANAGER", "ROLE_DEPARTMENT_MANAGER", "ROLE_AREA_MANAGER", "ROLE_HR_ADMIN", "ROLE_SHIFT_SUPERVISOR"];
export const STAFF_ROLES = ["ROLE_HR", "ROLE_TEAM_LEAD", "ROLE_DOCTOR", "ROLE_NURSE", "ROLE_STAFF", "ROLE_SUPPORT_STAFF"];

export { genders, navItems, pageSizes, ... };
```

Role arrays used in both server pages (`.some(role => session?.roles?.includes(role))`) and client components. Always import from `@data`.

---

## 14. Index Barrel Exports

Every `components/` folder inside a feature must have an `index.ts` that re-exports all public components.

```typescript
// app/(private)/attendance/components/index.ts
import AttendanceTable from "./attendance-table";
import UserAttendanceDialogView from "./user-attendance-dialog";
import columns from "./columns";
import ExportDialog from "./export-dialog";

export { AttendanceTable, UserAttendanceDialogView, columns, ExportDialog };
```

```typescript
// app/(private)/organization/department/components/index.ts
import CreateDepartmentDialog from "./create-department-dialog";
import DepartmentsDetails from "./departments-details";
import AssignedDepartmentsTable from "./assigned-departments-table";

export { CreateDepartmentDialog, DepartmentsDetails, AssignedDepartmentsTable };
```

**Rules:**
- Import with default import, re-export as named export
- Only export what is used outside the folder
- Internal-only components (like `options.tsx`) do not need to be in the index

---

## 15. Pagination Controls

Use the shared `<TablePaginationControls>` component for all tables.

```typescript
// Usage
import { TablePaginationControls } from "@components/common/table-pagination-controls";

<TablePaginationControls
    table={table}
    totalElementsCount={totalElementsCount}
    footerHeading="Departments"  // shown as "Total Departments: N"
/>
```

The component provides: page X of Y, go-to-page input, page size selector, prev/next buttons.

---

## 16. Session & Auth Helpers (Server)

These helpers are used only in Server Components and `"use server"` functions.

```typescript
// lib/getServerSession.ts — decode JWT from cookie
import { cookies } from "next/headers";
import { jwtDecode } from "jwt-decode";

export default async function getServerSession() {
    const token = (await cookies()).get("JWT_TOKEN")?.value;
    const decodedToken: Token | null = token ? jwtDecode(token) : null;
    const session: AuthSession = {
        name: decodedToken?.name ?? "",
        roles: decodedToken?.roles ?? [],
        uuid: decodedToken?.uuid ?? decodedToken?.sub ?? "",
        email: decodedToken?.email ?? "",
        contactNo: decodedToken?.contactNo ?? "",
        avatarUrl: decodedToken?.avatarUrl ?? "",
        token: token ?? null,
    };
    return session;
}
```

```typescript
// lib/getToken.ts
"use server";
import { cookies } from "next/headers";

export async function getToken() {
    const token = (await cookies()).get("JWT_TOKEN")?.value;
    return token;
}
```

```typescript
// lib/getRefreshToken.ts
"use server";
import { cookies } from "next/headers";

export const getRefreshToken = async () => {
    const token = (await cookies()).get("REFRESH_TOKEN")?.value;
    return token;
};
```

Server-side API call with auth:
```typescript
const token = await getToken();
const refreshToken = await getRefreshToken();
const response = await axios.get(`/hospital-management/api/...`, {
    headers: { cookie: `JWT_TOKEN=${token};REFRESH_TOKEN=${refreshToken}` },
});
```

---

## 17. Axios Config

```typescript
// config/axios.ts
import Axios from "axios";

const axios = Axios.create({
    baseURL: process.env.NEXT_PUBLIC_API_URL,
    headers: { "Content-Type": "application/json" },
    withCredentials: true,
});

axios.interceptors.response.use(
    response => response,
    error => {
        if (error?.response?.status === 401) {
            window.location.replace(`/auth/login`);
        }
        return Promise.reject(error);
    }
);

export default axios;
```

- `baseURL` comes from `NEXT_PUBLIC_API_URL` env variable
- `withCredentials: true` sends cookies automatically on client-side calls
- 401 interceptor redirects to `/auth/login`
- All API paths are prefixed with `/hospital-management/api/`

---

## 18. Role-Based Rendering

### Server-side (page.tsx)

```typescript
const session = await getServerSession();
const isAdmin = ADMIN_ROLES.some((role: string) => session?.roles?.includes(role));
const isManager = MANAGER_ROLES.some((role: string) => session?.roles?.includes(role));

if (isAdmin) { return <AdminView ... />; }
if (isManager) { return <ManagerView ... />; }
return <AccessDeniedView />;
```

### Client-side (options.tsx / table components)

```typescript
const canUpdate =
    session?.roles?.includes("ROLE_SYSTEM_ADMIN") ||
    session?.roles?.includes("ROLE_ORG_ADMIN") ||
    session?.roles?.includes("ROLE_BRANCH_MANAGER");

{canUpdate && <DropdownMenuItem>Update</DropdownMenuItem>}
```

### Access denied screen pattern

```tsx
<section className="flex h-full min-h-[calc(100vh-4rem)] w-full flex-col items-center justify-center gap-2 p-5">
    <h1 className="text-foreground text-center text-xl font-medium">
        You do not have access to this page.
        <br /> Please contact your administrator for assistance.
    </h1>
</section>
```

### Empty state pattern (no data)

```tsx
<section className="flex h-full min-h-[calc(100vh-4rem)] w-full flex-col items-center justify-center gap-2 p-5">
    <div className="border-border bg-muted flex w-full max-w-md flex-col items-center justify-center rounded-2xl border border-dashed py-20 text-center">
        <p className="text-muted-foreground text-xl font-semibold">No X created yet</p>
        <p className="text-muted-foreground mt-2 text-sm">Please create X first to proceed.</p>
    </div>
</section>
```

---

## Quick Checklist for New Features

When adding a new feature module, create the following files:

```
app/(private)/<feature>/
├── page.tsx                          ← async Server Component
└── components/
    ├── index.ts                      ← barrel re-exports
    ├── columns.tsx                   ← ColumnDef array or factory function
    ├── <feature>-table.tsx           ← client table with useQuery
    ├── create-<feature>-dialog.tsx   ← create form dialog
    ├── update-<feature>-dialog.tsx   ← update form dialog
    ├── view-<feature>-dialog.tsx     ← read-only view dialog
    └── options.tsx                   ← row actions dropdown

schemas/
└── <feature>.ts                      ← Create<Feature>Schema, Update<Feature>Schema

types/
└── <Feature>.d.ts                    ← ambient type declaration
```
