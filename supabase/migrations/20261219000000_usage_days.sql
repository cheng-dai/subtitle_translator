-- Anonymous daily usage summaries, one row per installation per day
-- (docs/specs/2026-12-19-usage-stats.md). Written only by the usage-report
-- function with the service role; never readable through the public API.
create table public.usage_days (
  installation_hash text not null check (installation_hash ~ '^[a-f0-9]{64}$'),
  day date not null,
  version text not null,
  access text not null check (access in ('not_started', 'trial', 'ended', 'paid')),
  sites text[] not null default '{}' check (sites <@ array['svt', 'urplay', 'youtube']),
  locked_video boolean not null default false,
  popup_opened boolean not null default false,
  clicked_buy boolean not null default false,
  received_at timestamptz not null default now(),
  primary key (installation_hash, day)
);
alter table public.usage_days enable row level security;

-- Installations that used Lingon on each site per day; a day with no site
-- (popup only, or locked out without a site) counts under 'none'.
create view public.usage_daily_active with (security_invoker = true) as
select day, coalesce(site, 'none') as site, count(distinct installation_hash) as installations
from public.usage_days
left join lateral unnest(sites) as site on true
group by day, coalesce(site, 'none');

-- The path from trial to paying: the first day each installation was seen in
-- each state, and the first day it clicked Buy.
create view public.usage_access_path with (security_invoker = true) as
select
  installation_hash,
  min(day) as first_seen,
  min(day) filter (where access = 'trial') as first_trial,
  min(day) filter (where access = 'ended') as first_ended,
  min(day) filter (where locked_video) as first_locked_video,
  min(day) filter (where clicked_buy) as first_clicked_buy,
  min(day) filter (where access = 'paid') as first_paid
from public.usage_days
group by installation_hash;

revoke all on public.usage_days, public.usage_daily_active, public.usage_access_path
  from anon, authenticated;
