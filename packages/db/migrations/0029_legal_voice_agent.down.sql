create or replace function app.agent_runs_this_month() returns int language sql stable security definer set search_path = public as $$
  select count(*)::int from agent_runs where association_id = app.cur_assoc() and created_at >= date_trunc('month', now()) and status <> 'failed' $$;
drop table if exists voice_call_turns;
drop table if exists voice_calls;
drop table if exists voice_settings;
