-- AI agents: settings per association, the approved provider switch, every run and chat turn, and validator checks.
-- Agents only draft and recommend. They never send, publish, submit, move money or change access.

create table agent_provider (
  association_id uuid primary key references associations(id),
  enabled boolean not null default false,
  model text not null default 'claude-opus-5-5' check (length(model) between 3 and 80),
  effort text not null default 'medium' check (effort in ('low','medium','high')),
  monthly_run_limit int not null default 500 check (monthly_run_limit between 0 and 100000),
  approved_by uuid references users(id), approved_at timestamptz,
  updated_at timestamptz not null default now()
);
create table agent_settings (
  association_id uuid not null references associations(id),
  agent_key text not null check (agent_key ~ '^[a-z]{2,20}$'),
  enabled boolean not null default true,
  updated_by uuid references users(id), updated_at timestamptz not null default now(),
  primary key (association_id, agent_key)
);
create table agent_runs (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  user_id uuid not null references users(id) on delete cascade,
  agent_key text not null,
  kind text not null check (kind in ('chat','task','validation')),
  title text not null check (length(title) between 1 and 200),
  ask text not null check (length(ask) between 1 and 8000),
  context_digest text not null,
  output text,
  model text, prompt_version text not null,
  status text not null default 'draft' check (status in ('draft','approved','rejected','failed','refused')),
  input_tokens int, output_tokens int,
  checks_run_id uuid references agent_runs(id),                  -- for a validation: the run it checked
  validator_result text check (validator_result in ('pass','exceptions')),
  reviewed_by uuid references users(id), reviewed_at timestamptz, review_note text,
  created_at timestamptz not null default now()
);
create index agent_runs_user on agent_runs(association_id, user_id, agent_key, created_at desc);
create table agent_chat (
  id bigserial primary key,
  association_id uuid not null default app.cur_assoc() references associations(id),
  user_id uuid not null references users(id) on delete cascade,
  agent_key text not null,
  role text not null check (role in ('user','assistant')),
  body text not null check (length(body) between 1 and 60000),
  run_id uuid references agent_runs(id) on delete set null,
  created_at timestamptz not null default now()
);
create index agent_chat_user on agent_chat(association_id, user_id, agent_key, id);

do $$
declare t text;
begin
  foreach t in array array['agent_runs','agent_chat'] loop
    execute format('create trigger %I before insert on %I for each row execute function app.inherit_assoc()', t || '_assoc', t);
    execute format('create trigger %I before update on %I for each row execute function app.freeze_assoc()', t || '_assoc_frozen', t);
  end loop;
  foreach t in array array['agent_runs','agent_chat','agent_provider','agent_settings'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy assoc_scope on %I as restrictive for all using (app.cur_assoc() is null or association_id = app.cur_assoc()) with check (association_id = app.cur_assoc())', t);
  end loop;
end $$;
create policy ap_r on agent_provider for select using (true);
create policy ap_w on agent_provider for all using (app.has_perm('agents.manage')) with check (app.has_perm('agents.manage'));
create policy as_r on agent_settings for select using (true);
create policy as_w on agent_settings for all using (app.has_perm('agents.manage')) with check (app.has_perm('agents.manage'));
create policy ar_r on agent_runs for select using (user_id = app.uid() or app.has_perm('agents.read_logs'));
create policy ar_i on agent_runs for insert with check (user_id = app.uid());
create policy ar_u on agent_runs for update using (user_id = app.uid());
create policy ac_r on agent_chat for select using (user_id = app.uid() or app.has_perm('agents.read_logs'));
create policy ac_i on agent_chat for insert with check (user_id = app.uid());
create policy ac_d on agent_chat for delete using (user_id = app.uid());
create or replace function app.agent_runs_this_month() returns int language sql stable security definer set search_path = public as $$
  select count(*)::int from agent_runs where association_id = app.cur_assoc() and created_at >= date_trunc('month', now()) and status <> 'failed' $$;
select app.grant_runtime();
