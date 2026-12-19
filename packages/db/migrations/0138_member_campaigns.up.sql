-- RR-175 (C21-0306, Community Platform Prompt 14): ready member campaigns for the network office. Four campaigns, each with its own
-- audience worked out from membership records: onboarding (joined in the last 30 days), renewal (paid-through date in the next 30
-- days), inactive (no one at the business signed in for 60 days) and retention (dues late or in the grace days). The office edits the
-- message and sends it as an in-platform notice to each business's owners and managers. A business gets the same campaign at most once
-- in 30 days. Nothing goes outside the platform. The newest members come first; one Send reaches up to 200 businesses.
create table member_campaigns (
  association_id uuid not null default app.cur_assoc() references associations(id),
  key text not null check (key in ('onboarding', 'renewal', 'inactive', 'retention')),
  title text not null check (char_length(title) between 3 and 120),
  body text not null check (char_length(body) between 10 and 1000),
  link text not null check (link ~ '^/[a-z0-9/?=&_-]*$' and char_length(link) <= 200),
  updated_by uuid references users(id),
  updated_at timestamptz not null default now(),
  primary key (association_id, key)
);
create table member_campaign_sends (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  key text not null check (key in ('onboarding', 'renewal', 'inactive', 'retention')),
  business_id uuid not null references businesses(id) on delete cascade,
  sent_by uuid not null references users(id),
  sent_at timestamptz not null default now()
);
create index member_campaign_sends_recent on member_campaign_sends(association_id, key, business_id, sent_at desc);
alter table member_campaigns enable row level security;
alter table member_campaign_sends enable row level security;
create policy mc_r on member_campaigns for select using (association_id = app.cur_assoc() and app.has_perm('members.read'));
create policy mc_w on member_campaigns for all using (association_id = app.cur_assoc() and app.has_perm('members.message')) with check (association_id = app.cur_assoc() and app.has_perm('members.message'));
create policy mcs_r on member_campaign_sends for select using (association_id = app.cur_assoc() and app.has_perm('members.read'));
create policy mcs_i on member_campaign_sends for insert with check (association_id = app.cur_assoc() and app.has_perm('members.message') and sent_by = app.uid());

-- The audience of one campaign, for office staff who read members. Leaves out businesses sent the same campaign in the last 30 days.
create function app.member_campaign_audience(k text) returns table(business_id uuid, name text, slug text, detail text) language plpgsql stable security definer set search_path = public as $$
declare today date := (now() at time zone 'America/Chicago')::date;
begin
  if not app.has_perm('members.read') then raise exception 'not allowed' using errcode = '42501'; end if;
  return query
  select b.id, b.display_name, b.slug, d.detail from memberships m join businesses b on b.id = m.business_id
  -- Joined: the first paid day, or the approval day for a member approved but not yet paid.
  cross join lateral (select coalesce(m.started_at, (select max(a.reviewed_at) from membership_applications a where a.business_id = b.id and a.status = 'approved')) joined) j
  cross join lateral (select case k
      when 'onboarding' then case when m.status in ('active', 'approved_unpaid') and j.joined >= now() - interval '30 days' then 'Joined ' || to_char(j.joined at time zone 'America/Chicago', 'FMMonth FMDD') end
      when 'renewal' then case when m.status in ('active', 'grace', 'past_due') and not m.complimentary and m.paid_through between today and today + 30 then 'Paid through ' || to_char(m.paid_through, 'FMMonth FMDD') end
      when 'inactive' then case when m.status = 'active' and not exists (select 1 from business_members bm join sessions s on s.user_id = bm.user_id
          where bm.business_id = b.id and bm.status = 'active' and s.last_seen_at >= now() - interval '60 days') then 'No sign-in for 60 days' end
      when 'retention' then case when m.status in ('past_due', 'grace') then case m.status when 'past_due' then 'Dues are late' else 'In the grace days' end end
    end detail) d
  where m.association_id = app.cur_assoc() and d.detail is not null
    and not exists (select 1 from member_campaign_sends x where x.association_id = m.association_id and x.key = k and x.business_id = b.id and x.sent_at >= now() - interval '30 days')
  order by j.joined desc nulls last, b.display_name;
end $$;
insert into notification_event_defaults values ('membership.campaign','immediate','immediate','off','off') on conflict (event_key) do nothing;
select app.grant_runtime();
