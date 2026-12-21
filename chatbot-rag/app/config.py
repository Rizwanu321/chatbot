from functools import lru_cache
from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file='.env', extra='ignore')

    # ---- AWS (S3 file storage only; Bedrock is no longer used) ----
    aws_region: str = 'ap-southeast-2'
    aws_access_key_id: str = ''
    aws_secret_access_key: str = ''
    s3_bucket: str = ''
    max_upload_bytes: int = 10485760

    # ---- PostgreSQL ----
    database_url: str = ''

    # ---- Chat LLM: Groq (OpenAI-compatible API) ----
    groq_api_key: str = ''
    groq_chat_model: str = 'openai/gpt-oss-20b'
    groq_reasoning_effort: str = 'low'   # only sent to gpt-oss models
    chat_max_tokens: int = 1500          # reasoning tokens count toward this

    # ---- Embeddings ----
    # 'local'    -> fastembed model downloaded from Hugging Face, runs in-process (unlimited, free)
    # 'pinecone' -> Pinecone-hosted model (free Starter allowance is capped per month)
    embed_provider: str = 'local'
    # used when provider=local
    embed_model: str = 'ibm-granite/granite-embedding-small-english-r2'
    # used when provider=pinecone
    pinecone_embed_model: str = 'multilingual-e5-large'
    # Granite small=384, nomic=768, multilingual-e5-large=1024
    embed_dim: int = 384
    # persistent cache so restarts don't re-download
    embed_cache_dir: str = './models'

    # ---- Chunking (use ~600-800 for non-English text or e5 models) ----
    chunk_chars: int = 1000
    chunk_overlap: int = 150

    # ---- Pinecone vector DB ----
    pinecone_api_key: str = ''
    pinecone_index_name: str = 'chatbot-rag-index'
    pinecone_cloud: str = 'aws'
    pinecone_region: str = 'us-east-1'
    pinecone_ready_timeout: int = 180

    # ---- RAG behaviour ----
    # tune with the eval script; depends on the embedding model
    min_relevance: float = 0.4
    hitl_enabled: bool = True
    hitl_allow_self_approval: bool = True
    memory_turns: int = 3
    summary_single_pass_chunks: int = 12
    summary_max_chars: int = 12000
    summary_max_workspace_docs: int = 6
    summary_max_tokens: int = 2400

    # ---- Tavily Web Search ----
    web_search_enabled: bool = True
    tavily_api_key: str = ''
    tavily_search_depth: str = 'basic'
    tavily_max_results: int = 5
    tavily_timeout_seconds: int = 12
    web_search_max_requests_per_hour: int = 30

    # ---- Email Agent Delivery ----
    email_provider: str = 'console'
    email_from: str = 'noreply@rizai.local'
    smtp_host: str = ''
    smtp_port: int = 587
    smtp_username: str = ''
    smtp_password: str = ''
    smtp_use_tls: bool = True
    resend_api_key: str = ''
    email_allowed_domains: str = ''
    email_require_approval: bool = True
    email_allow_self_approval: bool = False
    email_max_requests_per_hour: int = 5

    # ---- Authentication & CORS ----
    jwt_secret_key: str = ''
    jwt_algorithm: str = 'HS256'
    access_token_expire_minutes: int = 30
    refresh_token_expire_days: int = 7
    cookie_secure: bool = False
    cookie_samesite: str = 'lax'
    default_tenant: str = 'default-workspace'
    admin_emails: str = ''
    cors_origins: str = 'http://localhost:3000'
    login_max_attempts: int = 5
    login_window_minutes: int = 15

    @model_validator(mode='after')
    def _validate(self):
        if self.embed_provider not in ('local', 'pinecone'):
            raise ValueError("EMBED_PROVIDER must be 'local' or 'pinecone'")
        if self.chunk_overlap >= self.chunk_chars:
            raise ValueError('CHUNK_OVERLAP must be smaller than CHUNK_CHARS')
        if self.cookie_samesite.lower() not in ('lax', 'strict', 'none'):
            raise ValueError("COOKIE_SAMESITE must be 'lax', 'strict', or 'none'")
        self.email_provider = self.email_provider.strip().lower()
        if self.email_provider not in ('console', 'smtp', 'ses', 'resend'):
            raise ValueError("EMAIL_PROVIDER must be 'console', 'smtp', 'ses', or 'resend'")
        self.tavily_search_depth = self.tavily_search_depth.strip().lower()
        if self.tavily_search_depth not in ('basic', 'advanced'):
            raise ValueError("TAVILY_SEARCH_DEPTH must be 'basic' or 'advanced'")
        if not (1 <= self.tavily_max_results <= 10):
            raise ValueError('TAVILY_MAX_RESULTS must be between 1 and 10')
        return self


@lru_cache
def settings() -> Settings:
    return Settings()


def is_web_search_configured() -> bool:
    s = settings()
    return bool(s.web_search_enabled and s.tavily_api_key.strip())
