CREATE TABLE IF NOT EXISTS documents (
    id uuid PRIMARY KEY,
    tenant_id text NOT NULL,
    title text NOT NULL,
    owner_sub text NOT NULL,
    allowed_groups text [] NOT NULL,
    s3_key text NOT NULL UNIQUE,
    status text NOT NULL CHECK(
        status IN (
            'pending',
            'processing',
            'ready',
            'failed',
            'retired'
        )
    ),
    current_version integer NOT NULL DEFAULT 1,
    chunk_count integer NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE documents ADD COLUMN IF NOT EXISTS chunk_count integer NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS documents_acl_idx ON documents(tenant_id, status);
CREATE INDEX IF NOT EXISTS documents_owner_idx ON documents(tenant_id, owner_sub, created_at DESC);
CREATE TABLE IF NOT EXISTS feedback (
    id bigserial PRIMARY KEY,
    tenant_id text NOT NULL,
    actor text NOT NULL,
    document_id uuid,
    conversation_id uuid,
    message_id bigint,
    rating integer NOT NULL CHECK(
        rating BETWEEN -1 AND 1
    ),
    note text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE feedback ADD COLUMN IF NOT EXISTS document_id uuid;
ALTER TABLE feedback ADD COLUMN IF NOT EXISTS conversation_id uuid;
ALTER TABLE feedback ADD COLUMN IF NOT EXISTS message_id bigint;
CREATE INDEX IF NOT EXISTS feedback_actor_idx ON feedback(tenant_id, actor, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS feedback_user_message_uidx
    ON feedback(tenant_id, actor, message_id)
    WHERE message_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS audit_events (
    id bigserial PRIMARY KEY,
    actor text NOT NULL,
    tenant_id text NOT NULL,
    action text NOT NULL,
    detail jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_tenant_time ON audit_events(tenant_id, created_at DESC);
CREATE TABLE IF NOT EXISTS approvals (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id text NOT NULL,
    requester text NOT NULL,
    question text NOT NULL,
    status text NOT NULL DEFAULT 'pending',
    reviewer text,
    created_at timestamptz NOT NULL DEFAULT now(),
    reviewed_at timestamptz
);
ALTER TABLE approvals ADD COLUMN IF NOT EXISTS conversation_id uuid;
ALTER TABLE approvals ADD COLUMN IF NOT EXISTS document_id uuid;
ALTER TABLE approvals ADD COLUMN IF NOT EXISTS message_id bigint;
ALTER TABLE approvals ADD COLUMN IF NOT EXISTS trigger_reason text NOT NULL DEFAULT 'sensitive_action';
ALTER TABLE approvals ADD COLUMN IF NOT EXISTS decision_note text NOT NULL DEFAULT '';
ALTER TABLE approvals ADD COLUMN IF NOT EXISTS executed boolean NOT NULL DEFAULT false;
ALTER TABLE approvals ADD COLUMN IF NOT EXISTS result_answer text;
ALTER TABLE approvals ADD COLUMN IF NOT EXISTS result_sources jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE approvals ADD COLUMN IF NOT EXISTS action_payload jsonb;
CREATE INDEX IF NOT EXISTS approvals_tenant_idx ON approvals(tenant_id, status);
CREATE INDEX IF NOT EXISTS approvals_message_idx ON approvals(tenant_id, message_id) WHERE message_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS approvals_requester_idx ON approvals(tenant_id, requester, created_at DESC);
CREATE TABLE IF NOT EXISTS conversations (
    id uuid PRIMARY KEY,
    tenant_id text NOT NULL,
    user_id text NOT NULL,
    title text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS conversations_user_idx ON conversations(tenant_id, user_id, updated_at DESC);

-- Persistent short-term conversation memory (Aurora, no local database).
CREATE TABLE IF NOT EXISTS chat_messages (
    id bigserial PRIMARY KEY,
    tenant_id text NOT NULL,
    user_id text,
    conversation_id uuid NOT NULL,
    role text NOT NULL CHECK(role IN ('user', 'assistant')),
    content text NOT NULL,
    sources jsonb NOT NULL DEFAULT '[]'::jsonb,
    status text NOT NULL DEFAULT 'answered',
    created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS user_id text;
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS sources jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'answered';
CREATE INDEX IF NOT EXISTS chat_messages_session_idx ON chat_messages(tenant_id, conversation_id, id DESC);
CREATE INDEX IF NOT EXISTS chat_messages_user_session_idx ON chat_messages(tenant_id, user_id, conversation_id, id DESC);

-- Authentication tables: users and hashed refresh tokens.
CREATE TABLE IF NOT EXISTS users (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id text NOT NULL,
    email text NOT NULL UNIQUE,
    full_name text NOT NULL,
    password_hash text NOT NULL,
    roles text [] NOT NULL DEFAULT ARRAY['user']::text[],
    groups text [] NOT NULL DEFAULT ARRAY['workspace']::text[],
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS users_tenant_email_idx ON users(tenant_id, email);
CREATE INDEX IF NOT EXISTS users_tenant_created_idx ON users(tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS refresh_tokens (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash text NOT NULL UNIQUE,
    expires_at timestamptz NOT NULL,
    revoked_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS refresh_tokens_user_idx ON refresh_tokens(user_id);
