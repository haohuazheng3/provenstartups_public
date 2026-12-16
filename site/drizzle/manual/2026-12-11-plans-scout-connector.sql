-- 2026-12-11 三档会员 + 站内 AI(问库 / Scout)+ 连接器(MCP + OAuth)。
-- 幂等:可以重复执行。用 scripts/apply-sql.ts 逐条跑(Neon HTTP 驱动一次一条语句)。

ALTER TABLE users ADD COLUMN IF NOT EXISTS tier text;
--> statement-breakpoint
ALTER TABLE users ADD COLUMN IF NOT EXISTS legacy_export boolean NOT NULL DEFAULT false;
--> statement-breakpoint
-- 三档上线前的会员一律是 Light($5),并保留当时权益里写着的全库导出
UPDATE users SET tier = 'light' WHERE plan = 'member' AND tier IS NULL;
--> statement-breakpoint
UPDATE users SET legacy_export = true WHERE (plan = 'member' OR is_admin) AND legacy_export = false AND created_at < '2026-12-13';
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS ai_usage (
  id serial PRIMARY KEY,
  public_id text NOT NULL,
  clerk_user_id text NOT NULL,
  kind text NOT NULL,
  model text,
  status text NOT NULL DEFAULT 'pending',
  tokens_in integer,
  tokens_cached integer,
  tokens_out integer,
  cost_micros integer,
  ms integer,
  meta jsonb,
  created_at timestamp NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS ai_usage_public_idx ON ai_usage (public_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS ai_usage_user_idx ON ai_usage (clerk_user_id, kind, created_at);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS ai_usage_created_idx ON ai_usage (created_at);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS scout_messages (
  id serial PRIMARY KEY,
  conversation_id text NOT NULL,
  clerk_user_id text NOT NULL,
  role text NOT NULL,
  content text NOT NULL,
  model text,
  slugs text[],
  usage_id integer,
  created_at timestamp NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS scout_messages_conv_idx ON scout_messages (clerk_user_id, conversation_id, id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS connector_usage (
  clerk_user_id text NOT NULL,
  day date NOT NULL,
  searches integer NOT NULL DEFAULT 0,
  reads integer NOT NULL DEFAULT 0,
  PRIMARY KEY (clerk_user_id, day)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS oauth_clients (
  id serial PRIMARY KEY,
  client_id text NOT NULL,
  client_name text,
  redirect_uris jsonb NOT NULL,
  created_at timestamp NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS oauth_clients_client_idx ON oauth_clients (client_id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS oauth_codes (
  id serial PRIMARY KEY,
  code_hash text NOT NULL,
  client_id text NOT NULL,
  clerk_user_id text NOT NULL,
  redirect_uri text NOT NULL,
  code_challenge text NOT NULL,
  scope text,
  resource text,
  expires_at timestamp NOT NULL,
  used_at timestamp,
  created_at timestamp NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS oauth_codes_hash_idx ON oauth_codes (code_hash);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS oauth_tokens (
  id serial PRIMARY KEY,
  access_hash text NOT NULL,
  refresh_hash text NOT NULL,
  client_id text NOT NULL,
  clerk_user_id text NOT NULL,
  scope text,
  access_expires_at timestamp NOT NULL,
  refresh_expires_at timestamp NOT NULL,
  revoked_at timestamp,
  last_used_at timestamp,
  created_at timestamp NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS oauth_tokens_access_idx ON oauth_tokens (access_hash);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS oauth_tokens_refresh_idx ON oauth_tokens (refresh_hash);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS oauth_tokens_user_idx ON oauth_tokens (clerk_user_id);
--> statement-breakpoint
-- 全文检索列:问库、Scout、连接器的关键词检索都走它(项目名/一句话权重最高,拆解正文最低)。
-- 生成列,导入脚本不用管;表达式里只能用 immutable 函数,所以不放 tools(array_to_string 是 stable)。
ALTER TABLE projects ADD COLUMN IF NOT EXISTS search tsvector GENERATED ALWAYS AS (
  setweight(to_tsvector('english'::regconfig, coalesce(name, '') || ' ' || coalesce(tagline, '')), 'A') ||
  setweight(to_tsvector('english'::regconfig, coalesce(one_liner, '') || ' ' || coalesce(category, '') || ' ' || coalesce(revenue, '') || ' ' || coalesce(team, '') || ' ' || coalesce(region, '')), 'B') ||
  setweight(to_tsvector('english'::regconfig, coalesce(quick_card, '{}'::jsonb)), 'C') ||
  setweight(to_tsvector('english'::regconfig, coalesce(deep_dive, '[]'::jsonb)), 'D')
) STORED;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS projects_search_idx ON projects USING gin (search);
