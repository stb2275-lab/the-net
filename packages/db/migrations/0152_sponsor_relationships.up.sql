-- RR-192 (sponsor program build list items 3 and 4): a named sponsor manager for each sponsor, a touchpoint log,
-- a short feedback form twice a year, and an introduction log in which the office introduces a sponsor only to
-- member businesses that said yes to sponsor introductions, and the member can decline.

create table sponsor_managers (
  association_id uuid not null default app.cur_assoc() references associations(id),
  business_id uuid not null references businesses(id),
  manager_id uuid not null references users(id),
  assigned_by uuid not null references users(id),
  assigned_at timestamptz not null default now(),
  primary key (association_id, business_id)
);
alter table sponsor_managers enable row level security;
create policy assoc_scope on sponsor_managers as restrictive for all using (association_id = app.cur_assoc()) with check (association_id = app.cur_assoc());
create policy smg_office on sponsor_managers for all using (app.has_perm('sponsors.manage')) with check (app.has_perm('sponsors.manage') and assigned_by = app.uid());

-- The sponsor's own team sees who its manager is. users rows are hidden from members, so the name comes through here.
create function app.sponsor_manager_of(biz uuid) returns table(manager_id uuid, name text) language sql stable security definer set search_path = public as $f$
  select m.manager_id, u.display_name from sponsor_managers m join users u on u.id = m.manager_id
  where m.association_id = app.cur_assoc() and m.business_id = biz and (app.in_biz(biz) or app.has_perm('sponsors.manage'))
$f$;

create table sponsor_touchpoints (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  business_id uuid references businesses(id),
  inquiry_id uuid references sponsor_inquiries(id),
  kind text not null check (kind in ('call','meeting','email','event','review','report','other')),
  happened_on date not null,
  note text not null check (length(note) between 2 and 2000),
  created_by uuid not null references users(id),
  created_at timestamptz not null default now(),
  check (num_nonnulls(business_id, inquiry_id) = 1)
);
create index sponsor_touchpoints_biz on sponsor_touchpoints(association_id, business_id, happened_on desc);
create index sponsor_touchpoints_inq on sponsor_touchpoints(association_id, inquiry_id, happened_on desc);
alter table sponsor_touchpoints enable row level security;
create policy assoc_scope on sponsor_touchpoints as restrictive for all using (association_id = app.cur_assoc()) with check (association_id = app.cur_assoc());
create policy stp_r on sponsor_touchpoints for select using (app.has_perm('sponsors.manage'));
create policy stp_i on sponsor_touchpoints for insert with check (app.has_perm('sponsors.manage') and created_by = app.uid());

-- The half of the year a date falls in, on Central time: 2026-H2.
create function app.half_year(d date) returns text language sql immutable as $f$ select to_char(d, 'YYYY') || '-H' || case when extract(month from d) <= 6 then '1' else '2' end $f$;
create function app.sponsor_active(biz uuid) returns boolean language sql stable security definer set search_path = public as $f$
  select exists (select 1 from sponsor_agreements g where g.business_id = biz and g.association_id = app.cur_assoc() and g.status = 'active'
    and g.starts_on <= (now() at time zone 'America/Chicago')::date and g.ends_on >= (now() at time zone 'America/Chicago')::date)
$f$;

create table sponsor_feedback (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  business_id uuid not null references businesses(id),
  period text not null check (period ~ '^[0-9]{4}-H[12]$'),
  goals_met text not null check (goals_met in ('yes','partly','no')),
  most_value text check (length(most_value) <= 2000),
  change text check (length(change) <= 2000),
  submitted_by uuid not null references users(id),
  submitted_at timestamptz not null default now(),
  unique (association_id, business_id, period)
);
alter table sponsor_feedback enable row level security;
create policy assoc_scope on sponsor_feedback as restrictive for all using (association_id = app.cur_assoc()) with check (association_id = app.cur_assoc());
create policy sfb_r on sponsor_feedback for select using (app.in_biz(business_id) or app.has_perm('sponsors.manage'));
create policy sfb_i on sponsor_feedback for insert with check (app.biz_role(business_id) in ('owner','manager') and submitted_by = app.uid()
  and period = app.half_year((now() at time zone 'America/Chicago')::date) and app.sponsor_active(business_id));

-- Members choose whether the office may introduce them to sponsors. Off until they say yes.
create table sponsor_intro_prefs (
  association_id uuid not null default app.cur_assoc() references associations(id),
  business_id uuid not null references businesses(id),
  open boolean not null default false,
  updated_by uuid not null references users(id),
  updated_at timestamptz not null default now(),
  primary key (association_id, business_id)
);
alter table sponsor_intro_prefs enable row level security;
create policy assoc_scope on sponsor_intro_prefs as restrictive for all using (association_id = app.cur_assoc()) with check (association_id = app.cur_assoc());
create policy sip_r on sponsor_intro_prefs for select using (app.in_biz(business_id) or app.has_perm('sponsors.manage'));
create policy sip_w on sponsor_intro_prefs for insert with check (app.biz_role(business_id) in ('owner','manager') and updated_by = app.uid());
create policy sip_u on sponsor_intro_prefs for update using (app.biz_role(business_id) in ('owner','manager')) with check (app.biz_role(business_id) in ('owner','manager') and updated_by = app.uid());

create table sponsor_introductions (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  sponsor_business_id uuid not null references businesses(id),
  member_business_id uuid not null references businesses(id),
  purpose text not null check (length(purpose) between 10 and 1000),
  status text not null default 'proposed' check (status in ('proposed','accepted','declined')),
  made_by uuid not null references users(id),
  created_at timestamptz not null default now(),
  answered_by uuid references users(id),
  answered_at timestamptz,
  decline_note text check (length(decline_note) <= 500),
  check (sponsor_business_id <> member_business_id),
  check ((status = 'proposed') = (answered_at is null) and (answered_by is null) = (answered_at is null)),
  check (status = 'declined' or decline_note is null)
);
create index sponsor_intros_sponsor on sponsor_introductions(association_id, sponsor_business_id, created_at desc);
create index sponsor_intros_member on sponsor_introductions(association_id, member_business_id, created_at desc);
create unique index sponsor_intros_open on sponsor_introductions(association_id, sponsor_business_id, member_business_id) where status = 'proposed';
alter table sponsor_introductions enable row level security;
create policy assoc_scope on sponsor_introductions as restrictive for all using (association_id = app.cur_assoc()) with check (association_id = app.cur_assoc());
create policy sin_office on sponsor_introductions for select using (app.has_perm('sponsors.manage'));
create policy sin_office_i on sponsor_introductions for insert with check (app.has_perm('sponsors.manage') and made_by = app.uid() and status = 'proposed');
create policy sin_member_r on sponsor_introductions for select using (app.in_biz(member_business_id));
create policy sin_member_u on sponsor_introductions for update using (app.biz_role(member_business_id) in ('owner','manager') and status = 'proposed')
  with check (app.biz_role(member_business_id) in ('owner','manager') and status in ('accepted','declined') and answered_by = app.uid());
-- The sponsor sees an introduction only once the member has said yes.
create policy sin_sponsor_r on sponsor_introductions for select using (app.in_biz(sponsor_business_id) and status = 'accepted');

create function app.sponsor_intro_rules() returns trigger language plpgsql security definer set search_path = public as $f$
declare lim int; used int;
begin
  if tg_op = 'UPDATE' then
    if (to_jsonb(new) - array['status','answered_by','answered_at','decline_note']) is distinct from (to_jsonb(old) - array['status','answered_by','answered_at','decline_note']) then
      raise exception 'sponsor_intro_locked' using hint = 'Only the answer to an introduction can change.';
    end if;
    if old.status <> 'proposed' then raise exception 'sponsor_intro_answered' using hint = 'This introduction already has an answer.'; end if;
    return new;
  end if;
  if not coalesce((select open from sponsor_intro_prefs p where p.association_id = new.association_id and p.business_id = new.member_business_id), false) then
    raise exception 'sponsor_intro_not_open' using hint = 'This member has not said yes to sponsor introductions.';
  end if;
  if not app.sponsor_active(new.sponsor_business_id) then
    raise exception 'sponsor_not_active' using hint = 'Introductions are for sponsors with an active agreement.';
  end if;
  select max(st.intros_per_quarter) into lim from sponsor_agreements g join sponsor_tiers st on st.key = g.tier_key and st.association_id = g.association_id
    where g.business_id = new.sponsor_business_id and g.association_id = new.association_id and g.status = 'active';
  if lim is not null then
    select count(*) into used from sponsor_introductions i where i.association_id = new.association_id and i.sponsor_business_id = new.sponsor_business_id
      and date_trunc('quarter', i.created_at at time zone 'America/Chicago') = date_trunc('quarter', now() at time zone 'America/Chicago');
    if used >= lim then raise exception 'sponsor_intro_limit' using hint = format('This package includes %s introductions a quarter, and they have all been made.', lim); end if;
  end if;
  return new;
end $f$;
create trigger sponsor_intro_rules before insert or update on sponsor_introductions for each row execute function app.sponsor_intro_rules();

-- Business names for the two sides of an introduction, for the people who can see that introduction.
create function app.sponsor_intro_names(i uuid) returns table(sponsor text, member text) language sql stable security definer set search_path = public as $f$
  select s.display_name, m.display_name from sponsor_introductions x join businesses s on s.id = x.sponsor_business_id join businesses m on m.id = x.member_business_id
  where x.id = i and x.association_id = app.cur_assoc()
    and (app.has_perm('sponsors.manage') or app.in_biz(x.member_business_id) or (app.in_biz(x.sponsor_business_id) and x.status = 'accepted'))
$f$;

insert into notification_event_defaults(event_key, in_app, push, email, sms) values
  ('sponsor.intro','immediate','off','off','off'), ('sponsor.intro_answer','immediate','off','off','off'), ('sponsor.feedback','immediate','off','off','off')
  on conflict do nothing;

select app.grant_runtime();
