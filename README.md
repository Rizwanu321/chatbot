# Riz AI

Full-stack RAG chatbot monorepo containing the Next.js frontend and FastAPI backend.

## Repository Layout

- `chatbot-frontend/` — Next.js 15 (App Router), TypeScript, Tailwind CSS, shadcn/ui, TanStack Query
- `chatbot-rag/` — FastAPI backend, LangGraph, Pinecone (vectors + hosted embeddings), PostgreSQL, S3
- `render.yaml` — Render Blueprint for the free FastAPI backend service
- `.github/workflows/` — GitHub Actions CI, deployment (Vercel + Render), and uptime alerting
- [DEPLOYMENT.md](./DEPLOYMENT.md) — Step-by-step free production deployment guide

## Local Development

### Backend (`chatbot-rag`)

```bash
cd chatbot-rag
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env  # fill in your keys (uses Pinecone-hosted embeddings by default)
python scripts/init_db.py
uvicorn app.main:app --reload --port 8000
```

### Frontend (`chatbot-frontend`)

```bash
cd chatbot-frontend
cp .env.example .env.local  # NEXT_PUBLIC_API_URL=http://localhost:8000
npm install
npm run dev
```

Open `http://localhost:3000`.

### Frontend Checks

```bash
cd chatbot-frontend
npm run typecheck
npm run lint
npm run build
```

## Deployment

See [DEPLOYMENT.md](./DEPLOYMENT.md) for the complete free production setup using **GitHub Actions**, **Vercel Hobby**, **Render Free**, and **Pinecone-hosted embeddings**.
