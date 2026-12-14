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
    memory_turns: int = 3

    @model_validator(mode='after')
    def _validate(self):
        if self.embed_provider not in ('local', 'pinecone'):
            raise ValueError("EMBED_PROVIDER must be 'local' or 'pinecone'")
        if self.chunk_overlap >= self.chunk_chars:
            raise ValueError('CHUNK_OVERLAP must be smaller than CHUNK_CHARS')
        return self


@lru_cache
def settings() -> Settings:
    return Settings()
