-- Run with: supabase db query --linked --file supabase/tests/ai_trials.sql
-- All test records and counter changes are rolled back.
begin;
do $$
declare
  identity_hash text := md5(gen_random_uuid()::text) || md5(gen_random_uuid()::text);
  expired_hash text := md5(gen_random_uuid()::text) || md5(gen_random_uuid()::text);
  today date := (now() at time zone 'UTC')::date;
  result text;
  count_after integer;
begin
  assert not has_function_privilege('anon', 'public.consume_ai_trial_request(text,timestamptz)', 'EXECUTE'),
    'Anonymous users must not call the quota function directly';
  assert not has_function_privilege('authenticated', 'public.consume_ai_trial_request(text,timestamptz)', 'EXECUTE');
  assert has_function_privilege('service_role', 'public.consume_ai_trial_request(text,timestamptz)', 'EXECUTE');
  assert not has_table_privilege('anon', 'public.ai_trials', 'SELECT');
  assert not has_table_privilege('anon', 'public.ai_daily_usage', 'UPDATE');

  -- Make quota checks independent of the day's existing usage, within this transaction.
  insert into public.ai_daily_usage values ('global', today, 0)
    on conflict (bucket, usage_date) do update set requests = 0;
  for i in 1..20 loop
    result := public.consume_ai_trial_request(identity_hash, now() - interval '1 hour');
    assert result = 'allowed', 'First twenty requests must be allowed';
  end loop;
  result := public.consume_ai_trial_request(identity_hash, now());
  assert result = 'limited', 'Twenty-first request must be limited';
  select requests into count_after from public.ai_daily_usage
    where bucket = identity_hash and usage_date = today;
  assert count_after = 20, 'Rejected requests must not increment usage';
  assert (select started_at = now() - interval '1 hour' from public.ai_trials
    where installation_hash = identity_hash), 'A later reported start must not extend a trial';

  result := public.consume_ai_trial_request(expired_hash, now() - interval '3 days');
  assert result = 'expired', 'Trial expires at exactly three days';
  result := public.consume_ai_trial_request(expired_hash, now());
  assert result = 'expired', 'A stored expired trial cannot restart';

  update public.ai_daily_usage set requests = 1000 where bucket = 'global' and usage_date = today;
  result := public.consume_ai_trial_request(md5(gen_random_uuid()::text) || md5(gen_random_uuid()::text), now());
  assert result = 'limited', 'Shared daily cap must limit new installations';
end;
$$;
rollback;
select 'AI trial expiry, daily quotas, and permissions passed; test changes rolled back' as result;
