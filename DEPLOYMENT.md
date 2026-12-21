# Free Production Deployment Guide

This guide deploys **Riz AI** for **\$0/month** using GitHub Actions for CI/CD, **Vercel Hobby** for the frontend, **Render Free** for the FastAPI backend, and **Pinecone-hosted embeddings** (`multilingual-e5-large`, 1024 dimensions).

GitHub Actions handles testing, builds, database migrations, deployments, and alerting. It does **not** host the running servers itself, and GitHub Pages cannot run this Next.js app because it uses middleware and server-side `/api/*` rewrites.

## Architecture

```mermaid
flowchart LR
    Browser["Browser"] -->|HTTPS| Vercel["Vercel Hobby\nNext.js 15 (/api rewrite)"]
    Vercel -->|HTTPS proxy| Render["Render Free (Oregon)\nFastAPI Docker (512 MB RAM)"]
    Browser -->|Presigned PUT/GET| S3["AWS S3"]
    Render -->|Internal URL| PG["Render PostgreSQL (Oregon)"]
    Render --> PC["Pinecone\n(Vectors + Hosted Embeddings)"]
    Render --> Groq["Groq LLM API"]
    Render --> S3
    Render --> Rius["RIUS Observability"]
    GHA["GitHub Actions"] -. "CI / Deploy" .-> Vercel
    GHA -. "CI / Migrate / API Deploy" .-> Render
    GHA -. "schema.sql" .-> PG
```

The browser calls `/api/*` on your Vercel domain. Next.js rewrites those requests to the Render backend, so auth cookies stay **first-party** (`COOKIE_SECURE=true`, `COOKIE_SAMESITE=lax`).

---

## 1. Embeddings (Pinecone-Hosted)

Production uses **Pinecone-hosted embeddings** (`EMBED_PROVIDER=pinecone`, `PINECONE_EMBED_MODEL=multilingual-e5-large`, `EMBED_DIM=1024`) instead of a local ONNX model.

- **Why:** `fastembed` is imported lazily, so setting `EMBED_PROVIDER=pinecone` keeps the ONNX model out of memory. Backend RAM drops from ~1 GB+ to ~250–350 MB, fitting cleanly inside free 512 MB hosts with faster cold starts and smaller Docker images.
- **Pinecone Starter (free) limits:** 5M embedding tokens/month per model (roughly ~20k chunks of 1000 chars/month), 2 GB storage, AWS `us-east-1` region. If you hit the quota, the app returns HTTP `503`.
- **New index:** `chatbot-rag-e5` (1024 dims, cosine) is incompatible with the old 384-dim `chatbot-rag-index`. `app/vector.py` creates `chatbot-rag-e5` automatically on first use.

### Re-index Existing Documents

After updating `chatbot-rag/.env` to `EMBED_PROVIDER=pinecone`, `PINECONE_EMBED_MODEL=multilingual-e5-large`, `EMBED_DIM=1024`, and `PINECONE_INDEX_NAME=chatbot-rag-e5`:

```bash
cd chatbot-rag
source .venv/bin/activate
python scripts/reindex.py --dry-run   # preview what will be re-indexed
python scripts/reindex.py             # re-embed all ready/failed documents into chatbot-rag-e5
```

Once verified, you can optionally delete the old `chatbot-rag-index` in the Pinecone console to free storage.

---

## 2. Push the Monorepo to GitHub

1. Create a new **empty** GitHub repository named `chatbot` (do **not** initialize with README or `.gitignore`).
   *(Alternative: rename your existing `chatbot-rag` repo on GitHub to `chatbot` and skip `set-url` below.)*
2. Update the remote and push:

```bash
git remote set-url origin https://github.com/Rizwanu321/chatbot.git
git push -u origin main
```

---

## 3. Set Up Render (Backend)

The repository includes [render.yaml](./render.yaml) at the root (Render Blueprint) with `plan: free`, `region: oregon` (same region as your Render Postgres), `rootDir: chatbot-rag`, and `autoDeployTrigger: off` so deploys only run through GitHub Actions after CI passes.

1. In the [Render Dashboard](https://dashboard.render.com/), click **New → Blueprint** and connect your GitHub repository.
2. Render reads `render.yaml` and prompts you for the `sync: false` environment variables:
   - `DATABASE_URL` — use the **Internal** PostgreSQL URL from your Render Postgres instance (faster, private network in Oregon).
   - `GROQ_API_KEY`
   - `PINECONE_API_KEY`
   - `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_REGION`, `S3_BUCKET`
   - `CORS_ORIGINS` — `https://<your-vercel-project>.vercel.app`
   - `ADMIN_EMAILS`
   - `RIUS_API_KEY`
   - `EMAIL_PROVIDER`, `EMAIL_FROM`
   - `SMTP_HOST`, `SMTP_USERNAME`, `SMTP_PASSWORD`
   - `TAVILY_API_KEY` *(optional — enables live Web & Hybrid search modes in chat)*
   *(Optional: if you switch from SMTP to Resend or restrict email domains later, add `RESEND_API_KEY` or `EMAIL_ALLOWED_DOMAINS` manually in the Render Dashboard.)*
   *(Render auto-generates `JWT_SECRET_KEY`, and pre-configures non-secret defaults in `render.yaml`: `EMBED_PROVIDER=pinecone`, `PINECONE_EMBED_MODEL=multilingual-e5-large`, `EMBED_DIM=1024`, `PINECONE_INDEX_NAME=chatbot-rag-e5`, `PINECONE_CLOUD=aws`, `PINECONE_REGION=us-east-1`, `PINECONE_READY_TIMEOUT=180`, `MAX_UPLOAD_BYTES=10485760`, `GROQ_CHAT_MODEL=openai/gpt-oss-20b`, `GROQ_REASONING_EFFORT=low`, `CHAT_MAX_TOKENS=1500`, `CHUNK_CHARS=1000`, `CHUNK_OVERLAP=150`, `MIN_RELEVANCE=0.4`, `HITL_ENABLED=true`, `HITL_ALLOW_SELF_APPROVAL=true`, `MEMORY_TURNS=6`, `DEFAULT_TENANT=default-workspace`, `COOKIE_SECURE=true`, `COOKIE_SAMESITE=lax`, `ACCESS_TOKEN_EXPIRE_MINUTES=30`, `REFRESH_TOKEN_EXPIRE_DAYS=7`, `LOGIN_MAX_ATTEMPTS=5`, `LOGIN_WINDOW_MINUTES=15`, `SMTP_PORT=587`, `SMTP_USE_TLS=true`, `EMAIL_REQUIRE_APPROVAL=true`, `EMAIL_ALLOW_SELF_APPROVAL=false`, `EMAIL_MAX_REQUESTS_PER_HOUR=5`, `RIUS_SERVICE_NAME=chatbot-rag`, and `RIUS_DISABLED=false`.)*

> **Copy-paste warning:** Local `chatbot-rag/.env` wraps some values in double quotes (e.g. `AWS_REGION = "ap-southeast-2"`). **Strip surrounding quotes `"..."`** when pasting values into Render, Vercel, or GitHub UI — those dashboards store literal quotes, which breaks `boto3`, API keys, and `CORS_ORIGINS`. Also **do not add a trailing `/`** to URLs (`CORS_ORIGINS`, `NEXT_PUBLIC_API_URL`, `BACKEND_URL`, `FRONTEND_URL`).
3. After the service is created:
   - Copy its **Service ID** (`srv-...`) from the service settings/URL.
   - Note its public URL (e.g. `https://chatbot-rag.onrender.com`).
4. Create a Render API key at **Account Settings → API Keys**.

---

## 4. Set Up Vercel (Frontend)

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
   - `NEXT_PUBLIC_API_URL` = `https://chatbot-rag.onrender.com` *(your actual Render backend URL)*

---

## 5. Configure GitHub Repository Settings

Go to **Repo → Settings → Secrets and variables → Actions**. Paste raw values **without surrounding quotes `"..."`** and **without trailing `/`** on URLs.

### Secrets
| Name | Value |
| --- | --- |
| `RENDER_API_KEY` | Render API key |
| `DATABASE_URL` | **External** PostgreSQL connection string (GitHub Actions runs outside Render) |
| `VERCEL_TOKEN` | Vercel API token |
| `VERCEL_ORG_ID` | `orgId` from `.vercel/project.json` |
| `VERCEL_PROJECT_ID` | `projectId` from `.vercel/project.json` |

### Variables
| Name | Example Value |
| --- | --- |
| `RENDER_SERVICE_ID` | `srv-xxxxxxxxxxxxxxxxxxxx` |
| `BACKEND_URL` | `https://chatbot-rag.onrender.com` |
| `FRONTEND_URL` | `https://your-project.vercel.app` |

Or configure them using the `gh` CLI:

```bash
gh secret set RENDER_API_KEY
gh secret set DATABASE_URL
gh secret set VERCEL_TOKEN
gh secret set VERCEL_ORG_ID
gh secret set VERCEL_PROJECT_ID

gh variable set RENDER_SERVICE_ID --body "srv-xxxxxxxxxxxxxxxxxxxx"
gh variable set BACKEND_URL --body "https://chatbot-rag.onrender.com"
gh variable set FRONTEND_URL --body "https://your-project.vercel.app"
```

### Environments & Branch Protection
1. Under **Settings → Environments**, create an environment named `production`.
2. Under **Settings → Branches**, protect `main` and require the CI checks (`Frontend (lint, typecheck, build)`, `Backend (syntax and import check)`, `Backend Docker build`).

---

## 6. Configure S3 Bucket CORS

Presigned uploads go directly from the browser to S3. Add this CORS rule in **AWS S3 → Bucket → Permissions → Cross-origin resource sharing (CORS)**:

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

## 7. Keep-Alive & Uptime Monitoring

Render's free web service spins down after **15 minutes** of inactivity (~1-minute cold start on the next request). The free tier includes **750 instance hours/month**, which covers one service running 24/7.

- **Keep-alive:** Set up a free external monitor on [UptimeRobot](https://uptimerobot.com/) (5-minute interval) or [cron-job.org](https://cron-job.org/) (10-minute interval) to hit:
  ```
  https://<your-render-service>.onrender.com/health/live
  ```
  *(Do **not** use a 10-minute GitHub Actions cron — that would consume ~4,300 Actions minutes/month, exceeding the 2,000 free minutes for private repos.)*
- **Alerting:** `.github/workflows/uptime.yml` runs every 6 hours to check `/health/ready` (verifies DB connectivity) and `/login`, emailing you on failure.

---

## 8. First Deployment

1. Open the **Actions** tab on GitHub.
2. Run **Deploy Backend** manually (`Run workflow`).
   - Runs CI, applies `chatbot-rag/infra/schema.sql`, triggers a Render deploy via the API, waits for status `live`, and smoke-tests `/health/ready`.
3. Run **Deploy Frontend** manually (`Run workflow`).
   - Runs CI, pulls Vercel production env, builds, and deploys the prebuilt bundle.
4. Verify:
   - Open `https://<your-render-service>.onrender.com/health/ready` → should return healthy DB status.
   - Open `https://<your-vercel-project>.vercel.app` → sign in and test chat and file upload.

---

## 9. Free-Tier Hosting Comparison

| Platform | Free RAM / CPU | Sleep / Cold Start | Card Required? | Notes |
| --- | --- | --- | --- | --- |
| **Render (chosen)** | 512 MB / 0.1 CPU | Sleeps after 15 min (~1 min wake) | No | Same Oregon region as your Render Postgres; 750 h/month; keep alive with UptimeRobot |
| **Koyeb** | 512 MB / 0.1 vCPU | Sleeps after 1 h (~1–5 s wake) | No | 1 free instance per org (Frankfurt or Washington, D.C.) |
| **Google Cloud Run** | Up to 2M req/month free | Scale-to-zero (fast wake) | **Yes** | Most production-grade option if you don't mind adding a billing card |
| **Hugging Face Spaces** | — | — | **Yes (PRO)** | Docker Spaces on `cpu-basic` now require a paid PRO plan (HTTP 402 on free accounts) |

---

## 10. Free-Tier Limits & Caveats

> **Render Free PostgreSQL expires after 30 days.** When it expires, your database is suspended/deleted.
> To move to a permanent free database later (such as **Neon**):
> 1. Create a free project on [neon.tech](https://neon.tech) and copy the connection string.
> 2. Update `DATABASE_URL` in **both** Render environment variables and GitHub repo secrets.
> 3. Re-run **Deploy Backend** — `scripts/init_db.py` creates all tables automatically using `CREATE ... IF NOT EXISTS`, then re-run `scripts/reindex.py` if migrating data.

- **512 MB RAM:** keep `--workers 1` in the `Dockerfile` and stay within `max_upload_bytes` (10 MB) for PDFs.
- **Ephemeral filesystem:** local files are wiped on restart/redeploy, which is fine because uploads are stored in S3
- **Vercel Hobby:** free for **non-commercial / personal** use only.
- **SSE streaming:** Vercel's external rewrite proxy may close very long Server-Sent Event responses; monitor long chats in production.
- **Groq & Pinecone:** free tiers have rate and monthly quota limits.
- **Secret hygiene:** rotate any API keys, DB credentials, or JWT secrets that were ever committed or shared.

---

## 11. Rollback

- **Backend:** Open **Render Dashboard → your service → Deploys → Rollback**, or re-run an older successful **Deploy Backend** workflow run in GitHub Actions.
- **Frontend:** Run `vercel rollback` locally inside `chatbot-frontend/`, or promote a previous deployment from the Vercel dashboard.
