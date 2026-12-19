-- Sponsor program rebuild (Steven, 19 December 2026, 03:30 UTC; plan in "THE NET Sponsor Program December 2026", Section 9 items 1, 2 and 7).
-- Package fields on sponsor tiers, the package limit and category exclusivity enforced here, a public inquiry that starts the sponsor
-- pipeline, live network counts for the public page, and renewal notices at 90 and 30 days by default.

alter table sponsor_tiers
  add column kind text not null default 'annual' check (kind in ('annual','program','event')),
  add column fits text check (length(fits) <= 300),
  add column active_limit int check (active_limit between 1 and 1000),
  add column category_exclusive boolean not null default false,
  add column placements text[] not null default '{}',
  add column intros_per_quarter int check (intros_per_quarter between 0 and 100),
  add column speaking_seats int check (speaking_seats between 0 and 100),
  add column spotlight_interviews int check (spotlight_interviews between 0 and 100),
  add column deliverables_template text[] not null default '{}';

-- A sponsorship can be offered or switched on only while its package has room, and a category exclusive package allows one sponsor per
-- business category (the business's primary industry) at a time. This is exclusive sponsor recognition, not an exclusive provider deal.
create or replace function app.sponsor_package_rules() returns trigger language plpgsql security definer set search_path = public as $$
declare t sponsor_tiers; n int; ind int;
begin
  if new.status not in ('offered','accepted','active') then return new; end if;
  if tg_op = 'UPDATE' and old.status = new.status then return new; end if;
  select * into t from sponsor_tiers where association_id = new.association_id and key = new.tier_key;
  if not found then return new; end if;
  if new.status = 'active' and t.active_limit is not null then
    select count(*) into n from sponsor_agreements g where g.association_id = new.association_id and g.tier_key = new.tier_key and g.status = 'active' and g.id <> new.id
      and g.business_id <> new.business_id;
    if n >= t.active_limit then raise exception 'sponsor_package_full' using hint = format('The %s package already has %s active sponsors, its limit.', t.name, t.active_limit); end if;
  end if;
  if t.category_exclusive then
    select primary_industry_id into ind from businesses where id = new.business_id;
    if ind is not null and exists (select 1 from sponsor_agreements g join businesses b on b.id = g.business_id where g.association_id = new.association_id and g.tier_key = new.tier_key
        and g.status in ('offered','accepted','active') and g.id <> new.id and g.business_id <> new.business_id and b.primary_industry_id = ind) then
      raise exception 'sponsor_category_taken' using hint = format('Another business in the same category already holds or has been offered the %s package.', t.name);
    end if;
  end if;
  return new;
end $$;
create trigger sponsor_package_rules before insert or update of status on sponsor_agreements for each row execute function app.sponsor_package_rules();

-- Spots left per package, for the public comparison.
create or replace function app.sponsor_package_spots() returns table(tier_key text, active int, spots_left int)
language sql stable security definer set search_path = public as $$
  select t.key, (select count(distinct g.business_id)::int from sponsor_agreements g where g.association_id = t.association_id and g.tier_key = t.key and g.status = 'active'),
    case when t.active_limit is null then null else greatest(t.active_limit - (select count(distinct g.business_id)::int from sponsor_agreements g where g.association_id = t.association_id and g.tier_key = t.key and g.status = 'active'), 0) end
  from sponsor_tiers t where t.association_id = app.cur_assoc() and t.active
$$;

-- Network facts for the public sponsor page, all from records. Zero means not shown.
create or replace function app.sponsor_network_facts() returns table(member_businesses int, industries int, network_events int, spotlight_features int, reported_cents bigint)
language sql stable security definer set search_path = public as $$
  select (select count(*)::int from businesses b where b.association_id = app.cur_assoc() and app.biz_listed(b.id)),
    (select count(distinct b.primary_industry_id)::int from businesses b where b.association_id = app.cur_assoc() and app.biz_listed(b.id) and b.primary_industry_id is not null),
    (select count(*)::int from events e where e.association_id = app.cur_assoc() and e.network_event and e.status in ('published','completed') and e.starts_at >= now() - interval '12 months' and e.starts_at <= now()),
    (select count(*)::int from spotlight_features f where f.association_id = app.cur_assoc() and f.status = 'published'),
    (select coalesce(sum(r.amount_cents), 0)::bigint from revenue_reports r where r.association_id = app.cur_assoc() and r.from_business_id is not null)
$$;

-- A company asks the sponsorship office for a conversation from the public page. It need not be a member. This is the Inquiry stage.
create table sponsor_inquiries (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  company text not null check (length(company) between 2 and 160),
  contact_name text not null check (length(contact_name) between 2 and 120),
  email text not null check (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and length(email) <= 200),
  phone text check (length(phone) <= 40),
  interest text check (length(interest) <= 60),
  message text check (length(message) <= 2000),
  stage text not null default 'inquiry' check (stage in ('inquiry','conversation','proposal_sent','closed')),
  close_reason text check (length(close_reason) <= 300),
  manager_id uuid references users(id),
  business_id uuid references businesses(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index sponsor_inquiries_assoc on sponsor_inquiries(association_id, stage, created_at desc);
alter table sponsor_inquiries enable row level security;
create policy assoc_scope on sponsor_inquiries as restrictive for all using (app.cur_assoc() is null or association_id = app.cur_assoc()) with check (association_id = app.cur_assoc());
create policy si_office on sponsor_inquiries for all using (app.has_perm('sponsors.manage')) with check (app.has_perm('sponsors.manage'));
create policy si_i on sponsor_inquiries for insert with check (stage = 'inquiry' and manager_id is null and business_id is null and close_reason is null);

-- Renewal notices: first at 90 days, second at 30 days, unless the office changed them.
alter table sponsor_renewal_settings alter column first_days set default 90, alter column second_days set default 30;
create or replace function app.sponsor_renewal_days() returns int language sql stable security definer set search_path = public as $$
  select coalesce((select first_days from sponsor_renewal_settings where association_id = app.cur_assoc()), 90) $$;

insert into notification_event_defaults(event_key, in_app, push, email, sms) values ('sponsor.inquiry', 'immediate', 'off', 'off', 'off') on conflict do nothing;
select app.grant_runtime();
