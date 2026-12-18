-- RR-132 (S25-0631; matching member app R-134): the office sets sponsor renewal notices. On or off; the first notice 1 to 180 days before
-- the end date (default 60); an optional second notice (0 = none, fewer days than the first); and whether the sponsor's business is told
-- (default yes). The pipeline's renewal list follows the first notice window. Notices are in-app only.
create table sponsor_renewal_settings (
  association_id uuid primary key default app.cur_assoc() references associations(id),
  enabled boolean not null default true,
  first_days int not null default 60 check (first_days between 1 and 180),
  second_days int not null default 0 check (second_days >= 0 and (second_days = 0 or second_days < first_days)),
  notify_sponsor boolean not null default true,
  updated_by uuid references users(id),
  updated_at timestamptz not null default now()
);
alter table sponsor_renewal_settings enable row level security;
create policy srs_r on sponsor_renewal_settings for select using (association_id = app.cur_assoc());
create policy srs_w on sponsor_renewal_settings for all using (association_id = app.cur_assoc() and app.has_perm('sponsors.manage'))
  with check (association_id = app.cur_assoc() and app.has_perm('sponsors.manage'));

create or replace function app.sponsor_renewal_days() returns int language sql stable security definer set search_path = public as $$
  select coalesce((select first_days from sponsor_renewal_settings where association_id = app.cur_assoc()), 60) $$;

-- The sponsor business's own notices (for Home): its active sponsorships inside the first notice window, when notices are on and the
-- office tells sponsors. Only for people in that business.
create or replace function app.sponsor_renewal_due(b uuid) returns table (id uuid, tier_name text, ends_on_s text, days_left int)
language sql stable security definer set search_path = public as $$
  select g.id, g.tier_name, to_char(g.ends_on, 'YYYY-MM-DD'), (g.ends_on - (now() at time zone 'America/Chicago')::date)::int
  from sponsor_agreements g left join sponsor_renewal_settings s on s.association_id = g.association_id
  where g.business_id = b and app.in_biz(b) and g.association_id = app.cur_assoc() and g.status = 'active'
    and coalesce(s.enabled, true) and coalesce(s.notify_sponsor, true)
    and g.ends_on >= (now() at time zone 'America/Chicago')::date
    and g.ends_on - (now() at time zone 'America/Chicago')::date <= coalesce(s.first_days, 60)
    and not exists (select 1 from sponsor_agreements n where n.application_id = g.application_id and n.starts_on > g.ends_on and n.status in ('offered','accepted','active'))
  order by g.ends_on $$;

-- In-app only: no email, push or text by default.
insert into notification_event_defaults values ('sponsor.renewal', 'immediate', 'off', 'off', 'off')
  on conflict (event_key) do update set in_app = 'immediate', push = 'off', email = 'off', sms = 'off';

select app.grant_runtime();
