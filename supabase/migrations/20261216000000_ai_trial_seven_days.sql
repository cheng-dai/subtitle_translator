-- The free trial is now 7 days and starts the first time Lingon shows
-- subtitles (docs/decisions.md, 2026-12-16). Same function, longer window.
create or replace function public.consume_ai_trial_request(p_installation_hash text, p_trial_started_at timestamptz)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  trial_start timestamptz;
  today date := (now() at time zone 'UTC')::date;
  global_count integer;
  installation_count integer;
begin
  if p_installation_hash !~ '^[a-f0-9]{64}$' or p_trial_started_at is null
     or p_trial_started_at > now() then
    return 'expired';
  end if;
  insert into public.ai_trials values (p_installation_hash, p_trial_started_at)
  on conflict (installation_hash) do update
    set started_at = least(public.ai_trials.started_at, excluded.started_at)
  returning started_at into trial_start;
  if now() >= trial_start + interval '7 days' then return 'expired'; end if;

  -- Lock the shared daily bucket first so concurrent requests cannot exceed caps.
  insert into public.ai_daily_usage values ('global', today, 0) on conflict do nothing;
  select requests into global_count from public.ai_daily_usage
    where bucket = 'global' and usage_date = today for update;
  if global_count >= 1000 then return 'limited'; end if;
  insert into public.ai_daily_usage values (p_installation_hash, today, 0) on conflict do nothing;
  select requests into installation_count from public.ai_daily_usage
    where bucket = p_installation_hash and usage_date = today for update;
  if installation_count >= 20 then return 'limited'; end if;
  update public.ai_daily_usage set requests = requests + 1
    where usage_date = today and bucket in ('global', p_installation_hash);
  return 'allowed';
end;
$$;
revoke all on function public.consume_ai_trial_request(text, timestamptz) from public, anon, authenticated;
grant execute on function public.consume_ai_trial_request(text, timestamptz) to service_role;
