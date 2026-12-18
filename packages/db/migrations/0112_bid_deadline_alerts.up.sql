-- RR-133 (S25-0634; matching the member app's Bid deadlines alert rule): each member sets their own rule for government bid deadline
-- notices: on or off and how many days before the due date (0 to 60, default on and 3 days, as in the member app). Notices go to the
-- owner, managers and sales reps of the business tracking a bid that is Watching or Preparing. The event bid.deadline already exists
-- (0008) with its delivery defaults, which each member can change under Notifications.
create table bid_deadline_alerts (
  user_id uuid primary key references users(id) on delete cascade,
  enabled boolean not null default true,
  days_before int not null default 3 check (days_before between 0 and 60),
  updated_at timestamptz not null default now()
);
alter table bid_deadline_alerts enable row level security;
create policy bda_own on bid_deadline_alerts for all using (user_id = app.uid()) with check (user_id = app.uid());
select app.grant_runtime();
