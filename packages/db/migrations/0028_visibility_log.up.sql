-- F-10: My Numbers visibility tiles. The member's own log of inquiries and customers, two fields each. Never estimated.
create table visibility_log (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  business_id uuid not null references businesses(id) on delete cascade,
  user_id uuid not null references users(id),
  kind text not null check (kind in ('inquiry','customer')),
  who text not null check (length(who) between 2 and 160),
  source text not null check (length(source) between 2 and 120),
  logged_on date not null default (now() at time zone 'America/Chicago')::date,
  created_at timestamptz not null default now()
);
create index visibility_log_biz on visibility_log(business_id, logged_on desc);
create trigger visibility_log_assoc before insert on visibility_log for each row execute function app.inherit_assoc();
create trigger visibility_log_assoc_frozen before update on visibility_log for each row execute function app.freeze_assoc();
alter table visibility_log enable row level security;
create policy assoc_scope on visibility_log as restrictive for all using (app.cur_assoc() is null or association_id = app.cur_assoc()) with check (association_id = app.cur_assoc());
create policy vl_all on visibility_log for all using (app.in_biz(business_id)) with check (app.in_biz(business_id) and user_id = app.uid());
select app.grant_runtime();
