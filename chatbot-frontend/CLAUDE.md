# Frontend Coding Standards — Next.js (TanStack + Tailwind)

> **Source of Truth:** This document must be treated as the authoritative reference when generating, refactoring, or reviewing frontend code in this repository. All generated code must strictly adhere to these standards.

## Role & Expectations

Act as a senior frontend engineer specializing in Next.js applications:

- Write clean, production-ready TypeScript code.
- Follow scalable architecture and best practices.
- Add inline comments only for non-obvious logic; avoid over-explaining simple code.
- Focus on performance, maintainability, and readability.

---

## Core Principles

- Follow **Server-first architecture** using the Next.js App Router.
- Maintain strict separation between **Server Components** and **Client Components**.
- Prioritize **performance, scalability, and maintainability**.
- Enforce **type safety** using TypeScript.
- Use **modular, reusable, and clean component design**.
- Avoid unnecessary re-renders and API calls.

---

## Tech Stack Standards

| Layer | Standard |
| --- | --- |
| Framework | Next.js (App Router) |
| Language | TypeScript |
| Styling | Tailwind CSS |
| UI Components | shadcn/ui |
| Tables | TanStack Table |
| Data Fetching | TanStack Query |
| Forms | React Hook Form + Zod |
| HTTP Client | Axios (`@config/axios`) |
| State Management | Minimal (prefer server state via TanStack Query) |
| Icons | `lucide-react` |
| Notifications | `sonner` (toast feedback) |

---

## Project Architecture

### Feature-Based Structure

Each feature under `app/(private)/<feature>/` must follow this layout:

```text
app/(private)/<feature>/
├── page.tsx
└── components/
    ├── index.ts
    ├── columns.tsx
    ├── <feature>-table.tsx
    ├── create-<feature>-dialog.tsx
    ├── update-<feature>-dialog.tsx
    ├── view-<feature>-dialog.tsx
    └── options.tsx
```

### Supporting Folders

- `schemas/` → Zod validation schemas
- `types/` → Global `.d.ts` type declarations
- `data/` → Application constants (including role constants)
- `lib/` → Server utilities
- `config/` → Axios instance and shared configuration

---

## Component Standards

### Server Component Standards (`page.tsx`)

- Must always be a **Server Component** (never include `"use client"`).
- Must be `async`.
- Fetch initial data using Axios with auth cookies (`JWT_TOKEN`, `REFRESH_TOKEN`) via `getToken()` and `getRefreshToken()` from `@lib/*`.
- Call `getServerSession()` for user context.
- Perform role-based rendering using constants from `@data`.
- Pass fetched data as props to Client Components.
- Wrap data fetching in `try/catch` and return a fully typed safe default (never `{} as Response`) on failure.

### Client Component Standards

- Must include `"use client"` at the top of the file.
- Responsible for:
  - UI interactions
  - Tables
  - Forms
  - Dialogs
- Must **NOT** directly access server-only utilities.

---

## API & Data Fetching Rules

### Core HTTP Rules (Axios)

- Always import the shared Axios instance from `@config/axios`.
- Do **NOT** use native `fetch`.
- Build dynamic query strings with `URLSearchParams`; never concatenate query strings manually.
- Forward TanStack Query's `signal` to Axios requests to cancel stale in-flight search or pagination requests.

### Client-Side Data Fetching (TanStack Query)

- Use `useQuery` for `GET` requests and `useMutation` for `POST`, `PUT`, and `DELETE` requests.
- Always include all query dependencies (filters, pagination, sorting) in `queryKey` and destructure `{ queryKey, signal }` inside `queryFn`.
- Disable automatic retries: `retry: 0`.
- Seed `initialData` from Server Component props **only** for the initial default query state (e.g., empty search and page `0`), and use `placeholderData: keepPreviousData` for smooth search and pagination transitions so initial data is never applied to filtered or non-zero pages.
- Default destructured collections safely (e.g., `data: customers = []`).
- Handle `queryFn` errors explicitly: either rethrow after extracting/logging so TanStack Query's `isError` state activates, or notify via `sonner` (`toast.error`) if returning a safe fallback `[]` so failures are never silently masked as empty states.
- Invalidate relevant queries with `queryClient.invalidateQueries` and provide `sonner` toast feedback in `useMutation`.

```ts
import { keepPreviousData, type QueryFunctionContext, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import axios from "@config/axios";
import { getApiErrorMessage } from "@lib/api-error";

type CustomersQueryKey = ["customers", string, number];

const getCustomers = async ({ queryKey, signal }: QueryFunctionContext<CustomersQueryKey>): Promise<Customer[]> => {
    const [, search, page] = queryKey;
    const params = new URLSearchParams({ page: String(page ?? 0) });

    if (search) params.append("search", search);

    const { data } = await axios.get<CustomersResponse>(`/customer/get-all?${params.toString()}`, { signal });
    return data?.customers ?? [];
};

const isInitialQuery = !globalFilter && pagination.pageIndex === 0;

const { data: customers = [] } = useQuery<Customer[], Error, Customer[], CustomersQueryKey>({
    queryKey: ["customers", globalFilter, pagination.pageIndex],
    queryFn: getCustomers,
    initialData: isInitialQuery ? (initialData?.customers ?? []) : undefined,
    placeholderData: keepPreviousData,
    retry: 0,
});

// Mutations: invalidate queries and surface toast feedback
const queryClient = useQueryClient();

const createCustomer = useMutation({
    mutationFn: (payload: CreateCustomerInput) => axios.post("/customer/create", payload),
    onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: ["customers"] });
        toast.success("Customer created successfully.");
    },
    onError: (error: unknown) => {
        toast.error(getApiErrorMessage(error));
    },
});
```

### Server-Side Data Fetching

- Retrieve auth tokens using `getToken()` and `getRefreshToken()` from `@lib/*` (server-only; never import or call in Client Components).
- Build the `cookie` header conditionally, omitting undefined or empty tokens and joining with `"; "` so literal `"undefined"` values are never sent.
- Build query parameters using `URLSearchParams`.
- Wrap every request in `try/catch`, log the extracted error message, and return a **fully typed safe fallback** matching the response shape (e.g., `{ customers: [], total: 0 }`) — never `{} as CustomersResponse`.

```ts
import axios from "@config/axios";
import { getApiErrorMessage } from "@lib/api-error";
import { getRefreshToken, getToken } from "@lib/auth";

const fetchCustomers = async (page = 0, size = 10): Promise<CustomersResponse> => {
    const [token, refreshToken] = await Promise.all([getToken(), getRefreshToken()]);
    const cookieHeader = [
        token ? `JWT_TOKEN=${token}` : "",
        refreshToken ? `REFRESH_TOKEN=${refreshToken}` : "",
    ]
        .filter(Boolean)
        .join("; ");

    const params = new URLSearchParams({
        page: String(page),
        size: String(size),
    });

    try {
        const { data } = await axios.get<CustomersResponse>(`/customer/get-all?${params.toString()}`, {
            headers: cookieHeader ? { cookie: cookieHeader } : undefined,
        });

        return data;
    } catch (error: unknown) {
        console.error(getApiErrorMessage(error));
        return { customers: [], total: 0 };
    }
};
```

### Error Handling Standard

- Use `isAxiosError<ErrorData>(error)` from `"axios"` (instead of unchecked `as AxiosError` casts) with a safe fallback to `error.message` and a generic message, encapsulated in a shared helper (`@lib/api-error`) so both client and server extract `error.response?.data` consistently without crashing on non-Axios errors.
- Log server-side errors with `console.error(...)` and display client-side user-facing errors with `toast.error(...)` from `sonner`.

```ts
import { isAxiosError } from "axios";

export const getApiErrorMessage = (error: unknown, fallback = "Something went wrong"): string => {
    if (isAxiosError<ErrorData>(error)) {
        return error.response?.data?.message ?? error.message ?? fallback;
    }
    if (error instanceof Error) {
        return error.message;
    }
    return fallback;
};
```

---

## Table Standards (TanStack Table)

- All tables must be built with TanStack Table.
- Define column definitions in `columns.tsx`.
- Support sorting, pagination, and filtering via server-side controls:
  - `manualPagination: true`
  - `manualSorting: true`
  - `manualFiltering: true`
- Every table must include:
  - Debounced search input
  - Empty state
  - Loading state
  - Pagination controls

---

## Form & Schema Standards

### React Hook Form + Zod

- Every form must be backed by a Zod schema.
- Connect validation using `zodResolver`.
- Use controlled components via `<FormField />`.
- Reset the form after successful submission.
- Display validation messages using `<FormMessage />`.

### Zod Schemas (`schemas/`)

- Maintain one file per feature in `schemas/`.
- Follow consistent naming conventions:
  - `Create<Entity>Schema`
  - `Update<Entity>Schema`
- Use `.min()` for required string/value fields.
- Use `.refine()` for custom validation rules.
- Validate required arrays with `.min(1)`.

---

## Dialog Standards

- Build dialogs using shadcn/ui `Dialog`.
- Standard dialog layout:
  1. **Header**: Title and description.
  2. **Body**: Scrollable form or content area.
  3. **Footer**: Cancel and Action buttons.
- Button variants:
  - Cancel → `variant="outline"`
  - Action → `variant="gradient"`
- Prevent unwanted autofocus on open:

```tsx
onOpenAutoFocus={(e) => e.preventDefault()}
```

---

## Role-Based Access Control (RBAC)

- Define and import role constants from `@data`.
- Check user roles using:

```ts
session?.roles?.some((role) => ...)
```

- Enforce access control on **both**:
  - Server-side rendering (`page.tsx`)
  - Client-side UI controls

---

## Import Rules & Path Aliases

### Import Order

Maintain the following import order in every file:

1. `"use client"` (only when required for Client Components)
2. React / Next.js imports
3. Third-party libraries
4. UI components (`@components/*`)
5. Schemas (`@schemas/*`)
6. Constants (`@data`)
7. Lib / Config (`@lib/*`, `@config/*`)
8. Relative imports

### Path Aliases

Use configured path aliases instead of deep relative paths:

```text
@components/*
@schemas/*
@data
@lib/*
@config/*
```

---

## UI/UX Standards

- Use Tailwind CSS only for styling.
- Maintain spacing consistency (`gap`, `p`, `m`).
- Build responsive layouts with a mobile-first approach.
- Use consistent typography and layout structure across features.
- Always provide:
  - Empty states
  - Loading states
  - Error feedback

---

## Performance Rules

- Avoid unnecessary re-renders.
- Apply memoization (`useMemo`, `useCallback`, `React.memo`) when needed.
- Debounce search inputs (`500ms`).
- Use lazy loading where applicable.
- Minimize API calls through effective TanStack Query caching.
- Use `next/image`, `next/link`, and `next/dynamic` (code splitting / tree shaking) to optimize bundle size and Core Web Vitals (`LCP`, `CLS`, `INP`).
- Use virtualization or infinite scrolling when rendering very large client lists alongside server-side pagination.
- Define SEO `metadata` / `generateMetadata` and handle dynamic route edge cases (`notFound()`, error boundaries).

---

## Code Quality, Testing & Stability

- Avoid hardcoding values; extract shared constants to `@data`.
- Do not duplicate logic; extract reusable components and hooks.
- Avoid deep nesting; prefer early returns and small, focused components.
- Maintain consistent naming conventions across files and symbols.
- Handle edge cases and always fall back safely.
- Prevent runtime crashes caused by `undefined` or `null` values.
- Validate all inputs before making API calls.
- Enforce consistent formatting and linting with ESLint and Prettier, keeping UI, business logic, and API handling cleanly separated.

---

## Security Best Practices

- Prevent XSS: sanitize user inputs and avoid `dangerouslySetInnerHTML`.
- Never expose secrets or sensitive data in client code or `NEXT_PUBLIC_*` environment variables.
- Protect private routes using Next.js `middleware.ts` alongside server-side auth checks.
- Use HTTPS, secure `JWT_TOKEN` / `REFRESH_TOKEN` cookies, and CSRF-safe backend validation.
- Vet third-party packages and dependencies before adding them.

---

## Notifications & Icons

- Use `sonner` (`toast.success`, `toast.error`) for user-facing mutation and error feedback.
- Use `lucide-react` for all UI icons; keep icon sizing and stroke weight consistent with shadcn/ui.

---

## Environment & API Configuration

- Store the backend API base URL in `NEXT_PUBLIC_API_URL` (pointing to the `chatbot-rag` backend); never hardcode base URLs or secrets.
- Centralize base URL, headers, and `JWT_TOKEN` / `REFRESH_TOKEN` cookie handling inside `@config/axios`.
- Keep `.env.local` out of version control and document required variables in `.env.example`.

---

## Project Commands

Standard scripts (keep aligned with `package.json` once scaffolded):

- `npm run dev` — start local Next.js dev server
- `npm run build` — production build verification
- `npm run lint` — ESLint check
- `npm run typecheck` — `tsc --noEmit` type verification
- `npm run test` — run test suite

Always run `typecheck`, `lint`, and `build` before considering a feature complete.

---

**Compliance:** All generated and reviewed code must strictly adhere to every standard defined in this file.
