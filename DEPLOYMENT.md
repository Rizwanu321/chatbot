# Free Production Deployment Guide

This guide deploys **Riz AI** for **\$0/month** using GitHub Actions for CI/CD.

GitHub Actions handles testing, builds, database migrations, deployments, and uptime checks. It does **not** host the running servers itself, and GitHub Pages cannot run this Next.js app because it uses middleware and server-side `/api/*` rewrites.

## Architecture

```mermaid
flowchart LR
    Browser["Browser"] -->|HTTPS| Vercel["Vercel Hobby\nNext.js 15 (/api rewrite)"]
    Vercel -->|HTTPS proxy| HF["Hugging Face Spaces\nFastAPI Docker (16 GB RAM)"]
    Browser -->|Presigned PUT/GET| S3["AWS S3"]
    HF --> PG["Render PostgreSQL"]
    HF --> PC["Pinecone"]
    HF --> Groq["Groq LLM API"]
    HF --> S3
    HF --> Rius["RIUS Observability"]
    GHA["GitHub Actions"] -. "CI / Deploy / Cron" .-> Vercel
    GHA -. "CI / Migrate / Push" .-> HF
    GHA -. "schema.sql" .-> PG
```

The browser calls `/api/*` on your Vercel domain. Next.js rewrites those requests to the Hugging Face Space, so auth cookies stay **first-party** (`COOKIE_SECURE=true`, `COOKIE_SAMESITE=lax`).

---

## 1. Push the Monorepo to GitHub

The repository has been converted to a monorepo at the root while keeping the `chatbot-rag` git history.

1. Create a new **empty** GitHub repository named `chatbot` (do **not** initialize with README or `.gitignore`).
   *(Alternative: rename your existing `chatbot-rag` repo on GitHub to `chatbot` and skip `set-url` below.)*
2. Update the remote and push:

```bash
git remote set-url origin https://github.com/Rizwanu321/chatbot.git
git push -u origin main
```

---

## 2. Set Up Hugging Face Spaces (Backend)

1. Go to [huggingface.co/new-space](https://huggingface.co/new-space).
2. Settings:
   - **Owner:** your HF username (e.g. `rizwanu`)
   - **Space name:** `chatbot-rag`
   - **SDK:** `Docker`
   - **Template:** `Blank`
   - **Hardware:** `CPU basic` (free: 2 vCPU, 16 GB RAM)
   - **Visibility:** **Public** *(required so the backend URL is publicly reachable without an HF login; your secrets are stored encrypted and never exposed).*
3. Create a **Write** access token at [huggingface.co/settings/tokens](https://huggingface.co/settings/tokens).
4. In the Space, go to **Settings → Variables and secrets** and add every backend variable from `chatbot-rag/.env`:
   - **AWS / S3:** `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_REGION`, `S3_BUCKET`
   - **LLM (Groq):** `GROQ_API_KEY`, `GROQ_CHAT_MODEL`, `GROQ_REASONING_EFFORT`, `CHAT_MAX_TOKENS`
   - **Embeddings / Chunking:** `EMBED_PROVIDER`, `EMBED_MODEL`, `EMBED_DIM`, `CHUNK_CHARS`, `CHUNK_OVERLAP`, `MIN_RELEVANCE`
   - **Pinecone:** `PINECONE_API_KEY`, `PINECONE_INDEX_NAME`, `PINECONE_CLOUD`, `PINECONE_REGION`, `PINECONE_READY_TIMEOUT`
   - **Database:** `DATABASE_URL`
   - **Observability (RIUS):** `RIUS_API_KEY`, `RIUS_SERVICE_NAME`, `RIUS_DISABLED`, `RIUS_CAPTURE_CONTENT`
   - **App behavior:** `HITL_ENABLED`, `MEMORY_TURNS`, `DEFAULT_TENANT`, `ADMIN_EMAILS`
   - **Auth:** `JWT_SECRET_KEY`, `ACCESS_TOKEN_EXPIRE_MINUTES`, `REFRESH_TOKEN_EXPIRE_DAYS`, `COOKIE_SECURE`, `COOKIE_SAMESITE`, `CORS_ORIGINS`
   - **Email:** `EMAIL_PROVIDER`, `EMAIL_FROM`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `SMTP_USE_TLS`, `RESEND_API_KEY`, `EMAIL_ALLOWED_DOMAINS`, `EMAIL_REQUIRE_APPROVAL`, `EMAIL_ALLOW_SELF_APPROVAL`, `EMAIL_MAX_REQUESTS_PER_HOUR`

5. Use these **production** values:
   - `COOKIE_SECURE=true`
   - `COOKIE_SAMESITE=lax`
   - `CORS_ORIGINS=https://<your-vercel-project>.vercel.app`
   - Generate a **new** `JWT_SECRET_KEY`:
     ```bash
     python3 -c "import secrets; print(secrets.token_urlsafe(48))"
     ```
   - **Do NOT set `EMBED_CACHE_DIR`** — the `Dockerfile` already sets it to `/app/models` and pre-downloads the embedding model at build time.

Your Space backend URL will be:
```
https://<owner>-<space-name>.hf.space
```
(For example: `https://rizwanu-chatbot-rag.hf.space`.)

---

## 3. Set Up Vercel (Frontend)

GitHub Actions deploys the frontend with the Vercel CLI. `chatbot-frontend/vercel.json` disables Vercel's built-in Git auto-deploy so deployments only happen after CI passes.

1. Install the Vercel CLI and link `chatbot-frontend` **without** connecting Git:
   ```bash
   npm install -g vercel
   cd chatbot-frontend
   vercel link
   ```
   Leave **Root Directory** as the default (`.` inside `chatbot-frontend`).
2. Read your IDs from `chatbot-frontend/.vercel/project.json` (gitignored automatically):
   ```bash
   cat chatbot-frontend/.vercel/project.json
   ```
   Copy `orgId` (`VERCEL_ORG_ID`) and `projectId` (`VERCEL_PROJECT_ID`).
3. Create an API token at [vercel.com/account/tokens](https://vercel.com/account/tokens).
4. In the Vercel dashboard (**Project → Settings → Environment Variables**), add for both **Production** and **Preview**:
   - `NEXT_PUBLIC_API_URL` = `https://<owner>-<space-name>.hf.space`

---

## 4. Configure GitHub Repository Settings

Go to **Repo → Settings → Secrets and variables → Actions**.

### Secrets
| Name | Value |
| --- | --- |
| `HF_TOKEN` | Hugging Face **write** access token |
| `DATABASE_URL` | PostgreSQL connection string (Render) |
| `VERCEL_TOKEN` | Vercel API token |
| `VERCEL_ORG_ID` | `orgId` from `.vercel/project.json` |
| `VERCEL_PROJECT_ID` | `projectId` from `.vercel/project.json` |

### Variables
| Name | Example Value |
| --- | --- |
| `HF_SPACE` | `rizwanu/chatbot-rag` |
| `BACKEND_URL` | `https://rizwanu-chatbot-rag.hf.space` |
| `FRONTEND_URL` | `https://your-project.vercel.app` |

You can also set these with the `gh` CLI (it will prompt for secret values without storing them in shell history):

```bash
gh secret set HF_TOKEN
gh secret set DATABASE_URL
gh secret set VERCEL_TOKEN
gh secret set VERCEL_ORG_ID
gh secret set VERCEL_PROJECT_ID

gh variable set HF_SPACE --body "rizwanu/chatbot-rag"
gh variable set BACKEND_URL --body "https://rizwanu-chatbot-rag.hf.space"
gh variable set FRONTEND_URL --body "https://your-project.vercel.app"
```

### Environments & Branch Protection
1. Under **Settings → Environments**, create an environment named `production`.
2. Under **Settings → Branches**, add a branch protection rule for `main` and require the CI checks (`Frontend (lint, typecheck, build)`, `Backend (syntax and import check)`, `Backend Docker build`).

---

## 5. Configure S3 Bucket CORS

Presigned uploads go directly from the user's browser to S3. Add this CORS rule in **AWS S3 → Bucket → Permissions → Cross-origin resource sharing (CORS)**:

```json
[
  {
    "AllowedHeaders": ["*"],
    "AllowedMethods": ["GET", "PUT", "HEAD"],
    "AllowedOrigins": [
      "https://<your-vercel-project>.vercel.app",
      "http://localhost:3000"
    ],
    "ExposeHeaders": ["ETag"],
    "MaxAgeSeconds": 3000
  }
]
```

---

## 6. First Deployment

1. Open the **Actions** tab on GitHub.
2. Run **Deploy Backend** manually (`Run workflow`).
   - Runs CI, applies `chatbot-rag/infra/schema.sql`, pushes `chatbot-rag/` to your HF Space, and polls `/health/live` for up to 20 minutes.
   - The first Docker build on Hugging Face takes **5–10 minutes** while downloading dependencies and the embedding model.
3. Run **Deploy Frontend** manually (`Run workflow`).
   - Runs CI, pulls Vercel production env, builds, and deploys the prebuilt bundle.
4. Verify:
   - Open `https://<owner>-<space-name>.hf.space/health/ready` → should return healthy DB status.
   - Open `https://<your-vercel-project>.vercel.app` → sign in and test chat and file upload.

From then on, pushes to `main` touching `chatbot-rag/**` auto-deploy the backend, pushes touching `chatbot-frontend/**` auto-deploy the frontend, and frontend PRs get automatic Vercel Preview deployments.

---

## 7. Free-Tier Limits & Caveats

> **Render Free PostgreSQL expires after 30 days.** When it expires, your database is suspended/deleted.
> To move to a permanent free database later (such as **Neon**):
> 1. Create a free project on [neon.tech](https://neon.tech) and copy the connection string.
> 2. Update `DATABASE_URL` in **both** Hugging Face Space secrets and GitHub repo secrets.
> 3. Re-run the **Deploy Backend** workflow — `scripts/init_db.py` will create all tables automatically using `CREATE ... IF NOT EXISTS`.

- **Hugging Face Spaces:** sleeps after 48 hours of inactivity. The `uptime.yml` cron pings `/health/ready` every 6 hours to keep it awake and sends you an email if a check fails.
- **Vercel Hobby:** free for **non-commercial / personal** use only.
- **SSE streaming:** Vercel's external rewrite proxy may close very long Server-Sent Event responses; monitor long chats in production.
- **Groq & Pinecone:** free tiers have rate and quota limits.
- **Secret hygiene:** rotate any API keys, DB credentials, or JWT secrets that were ever committed or shared.

---

## 8. Rollback

- **Backend:** Open **Actions → Deploy Backend**, pick the last known good run, and click **Re-run all jobs** (or revert the commit on `main`).
- **Frontend:** Run `vercel rollback` locally inside `chatbot-frontend/`, or promote a previous deployment from the Vercel dashboard.
