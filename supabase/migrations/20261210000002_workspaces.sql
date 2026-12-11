-- Multi-domain Lens: any user can import a domain, map rules, build a graph.
create extension if not exists vector;

create table workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text not null default '',
  rules_text text not null default '',
  mapping jsonb,                       -- AI-proposed, user-confirmed schema + rules
  mapping_confirmed boolean not null default false,
  graph_stats jsonb,
  created_at timestamptz not null default now()
);

create table documents (
  id bigserial primary key,
  workspace_id uuid not null references workspaces(id) on delete cascade,
  source text not null,                -- filename or URL
  title text not null,
  chars int not null default 0,
  created_at timestamptz not null default now()
);

create table chunks (
  id bigserial primary key,
  workspace_id uuid not null references workspaces(id) on delete cascade,
  document_id bigint not null references documents(id) on delete cascade,
  ord int not null,
  content text not null,
  embedding vector(1536),
  extracted boolean not null default false
);
create index on chunks(workspace_id);
create index on chunks using hnsw (embedding vector_cosine_ops);

create table g_nodes (
  id bigserial primary key,
  workspace_id uuid not null references workspaces(id) on delete cascade,
  key text not null,                   -- normalized name
  name text not null,
  type text not null,
  aliases text[] not null default '{}',
  unique (workspace_id, key)
);

create table g_edges (
  id bigserial primary key,
  workspace_id uuid not null references workspaces(id) on delete cascade,
  src text not null,                   -- g_nodes.key
  dst text not null,
  type text not null,
  qualifier text,
  evidence text,                       -- verbatim quote from the chunk (receipt)
  chunk_id bigint references chunks(id) on delete set null,
  inferred boolean not null default false,
  rule_id text                         -- which rule produced an inferred edge
);
create index on g_edges(workspace_id);
create index on g_edges(chunk_id);

alter table workspaces enable row level security;
alter table documents enable row level security;
alter table chunks enable row level security;
alter table g_nodes enable row level security;
alter table g_edges enable row level security;
create policy "public read" on workspaces for select using (true);
create policy "public read" on documents for select using (true);
create policy "public read" on chunks for select using (true);
create policy "public read" on g_nodes for select using (true);
create policy "public read" on g_edges for select using (true);

create or replace function match_chunks(ws uuid, query_embedding vector(1536), k int default 6)
returns table(id bigint, document_id bigint, content text, title text, source text, similarity float)
language sql stable as $$
  select c.id, c.document_id, c.content, d.title, d.source, 1 - (c.embedding <=> query_embedding) as similarity
  from chunks c join documents d on d.id = c.document_id
  where c.workspace_id = ws and c.embedding is not null
  order by c.embedding <=> query_embedding
  limit k;
$$;
