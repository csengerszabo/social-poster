-- Social Poster update 3: YouTube and TikTok. Safe to run twice.
alter table public.accounts drop constraint if exists accounts_network_check;
alter table public.accounts add constraint accounts_network_check check (network in ('instagram','facebook','linkedin','youtube','tiktok'));
alter table public.posts drop constraint if exists posts_network_check;
alter table public.posts add constraint posts_network_check check (network in ('instagram','facebook','linkedin','youtube','tiktok'));
alter table public.posts add column if not exists title text not null default '';
