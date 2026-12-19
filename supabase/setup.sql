-- Social Poster database setup.
-- Paste this whole file into your Supabase project's SQL Editor and press Run. Safe to run twice.

create extension if not exists pg_cron;
create extension if not exists pg_net;

create table if not exists public.accounts (
  id text primary key,                      -- 'instagram:<ig_user_id>' or 'facebook:<page_id>'
  network text not null check (network in ('instagram','facebook')),
  remote_id text not null,
  name text not null,
  username text,
  picture_url text,
  page_id text,                             -- Facebook Page that owns the token
  access_token text not null,               -- long-lived Page access token
  connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null default gen_random_uuid(),   -- same id for the IG + FB copies of one post
  account_id text not null references public.accounts(id) on delete cascade,
  network text not null check (network in ('instagram','facebook')),
  post_type text not null default 'REELS' check (post_type in ('REELS','FEED','CAROUSEL','STORIES','TEXT')),
  caption text not null default '',
  first_comment text not null default '',
  collaborators text[] not null default '{}',
  share_to_feed boolean not null default true,
  media jsonb not null default '[]',        -- [{path,url,kind:'image'|'video'}]
  cover_url text,
  scheduled_at timestamptz not null,
  status text not null default 'scheduled' check (status in ('draft','scheduled','processing','published','failed')),
  container_id text,
  remote_id text,
  permalink text,
  error text,
  attempts int not null default 0,
  locked_until timestamptz,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists posts_due_idx on public.posts (status, scheduled_at);

create table if not exists public.media_stats (
  remote_id text primary key,
  account_id text not null references public.accounts(id) on delete cascade,
  network text not null,
  media_type text,
  product_type text,
  caption text,
  permalink text,
  thumbnail_url text,
  posted_at timestamptz,
  reach int, views int, likes int, comments int, saves int, shares int, interactions int,
  fetched_at timestamptz not null default now()
);
create index if not exists media_stats_account_idx on public.media_stats (account_id, posted_at desc);

create table if not exists public.account_daily (
  account_id text not null references public.accounts(id) on delete cascade,
  day date not null,
  followers int,
  new_followers int,
  reach int,
  views int,
  engaged int,
  interactions int,
  primary key (account_id, day)
);

create table if not exists public.online_followers (
  account_id text not null references public.accounts(id) on delete cascade,
  hour_start timestamptz not null,          -- UTC start of the hour
  value int not null,
  primary key (account_id, hour_start)
);

-- Only the server (secret key) may touch these tables: RLS on, no policies.
do $$
declare t text;
begin
  foreach t in array array['accounts','posts','media_stats','account_daily','online_followers'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

-- Public bucket: Instagram and Facebook download the media from here at publish time.
insert into storage.buckets (id, name, public)
values ('media', 'media', true)
on conflict (id) do nothing;

-- Later additions (LinkedIn + settings) are in 002_linkedin_and_settings.sql; run it too.
