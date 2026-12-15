-- Legal information voice agent (Steven, 15 December 2026): takes calls, answers questions, never gives legal advice.
-- Settings stay off until an administrator turns them on. No phone provider is connected or bought by this migration.
create table voice_settings (
  association_id uuid primary key default app.cur_assoc() references associations(id),
  enabled boolean not null default false,
  provider text not null default 'none' check (provider in ('none','twilio')),
  greeting text check (length(greeting) <= 1200),
  referral_text text check (length(referral_text) <= 800),
  human_contact text check (length(human_contact) <= 300),
  updated_by uuid references users(id),
  updated_at timestamptz not null default now()
);

create table voice_calls (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  channel text not null check (channel in ('test','phone')),
  provider_call_id text,
  caller text check (length(caller) <= 40),
  status text not null default 'open' check (status in ('open','ended')),
  outcome text check (outcome in ('answered','referred_attorney','transferred_human','agent_unavailable')),
  advice_declined int not null default 0,
  human_requested boolean not null default false,
  started_by uuid references users(id),
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  unique (association_id, provider_call_id)
);
create index voice_calls_recent on voice_calls(association_id, started_at desc);

create table voice_call_turns (
  id bigserial primary key,
  association_id uuid not null default app.cur_assoc() references associations(id),
  call_id uuid not null references voice_calls(id) on delete cascade,
  n int not null,
  speaker text not null check (speaker in ('caller','agent')),
  body text not null check (length(body) between 1 and 6000),
  flag text check (flag in ('disclaimer','advice_request','advice_blocked','human_requested','unavailable')),
  ai boolean not null default false,
  created_at timestamptz not null default now(),
  unique (call_id, n)
);

do $$ declare t text; begin
  foreach t in array array['voice_settings','voice_calls','voice_call_turns'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy assoc_scope on %I as restrictive for all using (app.cur_assoc() is null or association_id = app.cur_assoc()) with check (association_id = app.cur_assoc())', t);
  end loop;
end $$;
create trigger voice_calls_assoc_frozen before update on voice_calls for each row execute function app.freeze_assoc();
create policy vs_r on voice_settings for select using (app.has_perm('agents.read_logs') or app.has_perm('agents.manage'));
create policy vs_w on voice_settings for all using (app.has_perm('agents.manage')) with check (app.has_perm('agents.manage'));
create policy vc_r on voice_calls for select using (app.has_perm('agents.read_logs'));
create policy vc_w on voice_calls for all using (app.has_perm('agents.manage')) with check (app.has_perm('agents.manage'));
create policy vt_r on voice_call_turns for select using (app.has_perm('agents.read_logs'));
create policy vt_i on voice_call_turns for insert with check (app.has_perm('agents.manage'));
-- Agent answers on calls count toward the same monthly limit as other agent runs.
create or replace function app.agent_runs_this_month() returns int language sql stable security definer set search_path = public as $$
  select (select count(*)::int from agent_runs where association_id = app.cur_assoc() and created_at >= date_trunc('month', now()) and status <> 'failed')
       + (select count(*)::int from voice_call_turns where association_id = app.cur_assoc() and ai and created_at >= date_trunc('month', now())) $$;
select app.grant_runtime();
