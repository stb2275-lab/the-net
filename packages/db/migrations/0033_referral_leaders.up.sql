-- Referral leader (Steven, 16 December 2026): the member who brings in the most new members is highlighted at events more than less active members.
-- Steven chose "New members brought in" as what counts. A new member counts for the referring member when their application is approved and they
-- named that member, used that member's referral link, or came through that member's Bring Three invitation.
alter table membership_applications add column referred_by_business_id uuid references businesses(id);
alter table membership_applications add column referral_source text check (referral_source in ('link','chosen','bring_three'));
alter table membership_applications add column bring_three_invite_id uuid references bring_three_invites(id);

-- Applicants cannot read other members' records, so the referrer is looked up here.
create or replace function app.referrer_in_standing(s text, b uuid) returns uuid language sql stable security definer set search_path = public as $$
  select bz.id from businesses bz join memberships m on m.business_id = bz.id
  where (bz.slug = s or bz.id = b) and bz.association_id = app.cur_assoc() and m.status in ('active','grace','past_due','approved_unpaid') limit 1 $$;

create table member_referral_credits (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  referrer_business_id uuid not null references businesses(id) on delete cascade,
  new_business_id uuid not null references businesses(id) on delete cascade,
  application_id uuid references membership_applications(id) on delete set null,
  source text not null check (source in ('link','chosen','bring_three')),
  credited_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_reason text check (length(revoked_reason) <= 500),
  unique (new_business_id),
  check (referrer_business_id <> new_business_id)
);
create index member_referral_credits_ref on member_referral_credits(referrer_business_id, credited_at);

create table referral_highlights (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  month date not null check (extract(day from month) = 1),
  business_id uuid not null references businesses(id),
  new_members int not null check (new_members > 0),
  rule text not null,
  standings jsonb not null,
  chosen_by uuid not null references users(id),
  chosen_at timestamptz not null default now(),
  note text check (length(note) <= 500),
  unique (association_id, month)
);
create table referral_highlight_events (
  highlight_id uuid not null references referral_highlights(id) on delete cascade,
  event_id uuid not null references events(id) on delete cascade,
  association_id uuid not null default app.cur_assoc() references associations(id),
  added_by uuid not null references users(id),
  added_at timestamptz not null default now(),
  primary key (highlight_id, event_id)
);

insert into notification_event_defaults(event_key, in_app, push, email, sms) values
  ('referral.credit', 'immediate', 'off', 'off', 'off'), ('referral.highlight', 'immediate', 'off', 'off', 'off')
on conflict (event_key) do nothing;

alter table member_referral_credits enable row level security;
alter table referral_highlights enable row level security;
alter table referral_highlight_events enable row level security;
create policy assoc_scope on member_referral_credits as restrictive for all using (app.cur_assoc() is null or association_id = app.cur_assoc()) with check (association_id = app.cur_assoc());
create policy assoc_scope on referral_highlights as restrictive for all using (app.cur_assoc() is null or association_id = app.cur_assoc()) with check (association_id = app.cur_assoc());
create policy assoc_scope on referral_highlight_events as restrictive for all using (app.cur_assoc() is null or association_id = app.cur_assoc()) with check (association_id = app.cur_assoc());
-- Counts and names on the leader board are shared with members; credits are written only by the approval of an application.
create policy mrc_r on member_referral_credits for select using (app.active_member() or app.in_biz(referrer_business_id) or app.has_perm('members.read'));
create policy mrc_i on member_referral_credits for insert with check (app.has_perm('members.approve'));
create policy mrc_u on member_referral_credits for update using (app.has_perm('members.approve'));
create policy rh_r on referral_highlights for select using (true);
create policy rh_i on referral_highlights for insert with check ((app.has_perm('events.manage') or app.has_perm('members.approve')) and chosen_by = app.uid());
create policy rh_u on referral_highlights for update using (app.has_perm('events.manage') or app.has_perm('members.approve'));
create policy rhe_r on referral_highlight_events for select using (true);
create policy rhe_w on referral_highlight_events for all using (app.has_perm('events.manage') or app.has_perm('members.approve')) with check (app.has_perm('events.manage') or app.has_perm('members.approve'));
select app.grant_runtime();
-- Approving an application credits the Bring Three invitation that brought the new member in.
create policy b3_approve_u on bring_three_invites for update using (app.has_perm('members.approve')) with check (app.has_perm('members.approve'));
select app.grant_runtime();
