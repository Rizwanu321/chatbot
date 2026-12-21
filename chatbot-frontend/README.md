# Riz AI — Next.js Frontend

Next.js App Router frontend for the `chatbot-rag` FastAPI backend, built in strict compliance with [CLAUDE.md](./CLAUDE.md).

## Tech Stack
- **Next.js 15 (App Router)** + **TypeScript**
- **Tailwind CSS** + **shadcn/ui** (Radix primitives)
- **TanStack Query v5** + **TanStack Table v8**
- **React Hook Form** + **Zod**
- **Axios** (`@config/axios`) with `/api/*` Next.js rewrite proxy & 401 refresh interceptor
- **sonner** toasts + **lucide-react** icons + **next-themes**

## Getting Started

1. Ensure the `chatbot-rag` FastAPI backend is running on `http://localhost:8000`:
   ```bash
   cd ../chatbot-rag && source .venv/bin/activate && uvicorn app.main:app --reload --port 8000
   ```
2. Configure environment variables (`.env.local` is pre-created from `.env.example`):
   ```env
   NEXT_PUBLIC_API_URL=http://localhost:8000
   ```
3. Install dependencies and start the frontend dev server:
   ```bash
   npm install
   npm run dev
   ```
4. Open `http://localhost:3000` (redirects to `/login` or `/chat`).

## Verification Commands
```bash
npm run typecheck
npm run lint
npm run build
```
