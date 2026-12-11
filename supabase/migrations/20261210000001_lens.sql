-- Lens: two-layer graph RAG. Witness = passages, Lens = nodes/edges/patterns.

create table nodes (
  id text primary key,              -- slug, e.g. jon_snow
  name text not null,
  kind text not null default 'character',
  house text,
  aliases text[] default '{}',
  died_season int,
  died_episode int,
  death_manner text,
  canon text not null default 'show' -- show / book / both
);

create table edges (
  id bigserial primary key,
  src text not null references nodes(id) on delete cascade,
  dst text not null references nodes(id) on delete cascade,
  type text not null,               -- PARENT_OF, SIBLING_OF, KILLED, MARRIED_TO
  qualifier text,                   -- biological / legal / adoptive
  evidence text,                    -- receipt: where this fact came from
  source text not null              -- lancaster / fandom
);
create index on edges(src);
create index on edges(dst);

create table passages (
  id bigserial primary key,
  node_id text references nodes(id) on delete cascade,
  title text not null,
  section text not null,
  canon text not null default 'show',
  url text not null,
  body text not null,
  tsv tsvector generated always as (to_tsvector('english', title || ' ' || body)) stored
);
create index on passages using gin(tsv);

create table patterns (
  id text primary key,
  name text not null,
  definition text not null,
  commits text[] not null,
  near_miss text[] not null
);

alter table nodes enable row level security;
alter table edges enable row level security;
alter table passages enable row level security;
alter table patterns enable row level security;
create policy "public read" on nodes for select using (true);
create policy "public read" on edges for select using (true);
create policy "public read" on passages for select using (true);
create policy "public read" on patterns for select using (true);

create or replace function search_passages(q text, n int default 6)
returns table(id bigint, node_id text, title text, section text, canon text, url text, body text, rank real)
language sql stable as $$
  select p.id, p.node_id, p.title, p.section, p.canon, p.url, p.body,
         ts_rank(p.tsv, websearch_to_tsquery('english', q)) as rank
  from passages p
  where p.tsv @@ websearch_to_tsquery('english', q)
  order by rank desc
  limit n;
$$;
