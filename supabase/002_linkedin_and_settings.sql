-- Social Poster update 2: LinkedIn support + settings stored in the database. Safe to run twice.

create table if not exists public.app_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.app_settings enable row level security;
revoke all on public.app_settings from anon, authenticated;

alter table public.accounts add column if not exists token_expires_at timestamptz;

alter table public.accounts drop constraint if exists accounts_network_check;
alter table public.accounts add constraint accounts_network_check check (network in ('instagram','facebook','linkedin'));
alter table public.posts drop constraint if exists posts_network_check;
alter table public.posts add constraint posts_network_check check (network in ('instagram','facebook','linkedin'));
