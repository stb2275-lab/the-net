-- RR-152 (S25-0635): each member sets their own rule for grant deadline notices: on or off and how many days before the close date
-- (0 to 60, default on and 7 days). Notices go to the owner and managers of the business and the project owner, for each grant project
-- not yet submitted and with no decision whose close date is still ahead. The event grant.deadline already exists (0008) with its
-- delivery defaults, which each member can change under Notifications.
create table grant_deadline_alerts (
  user_id uuid primary key references users(id) on delete cascade,
  enabled boolean not null default true,
  days_before int not null default 7 check (days_before between 0 and 60),
  updated_at timestamptz not null default now()
);
alter table grant_deadline_alerts enable row level security;
create policy gda_own on grant_deadline_alerts for all using (user_id = app.uid()) with check (user_id = app.uid());
select app.grant_runtime();
