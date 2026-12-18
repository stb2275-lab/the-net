-- RR-138 (C21-0163 weekly business promotion; matching member app R-137). Member businesses ask to be featured for a week (weeks start
-- Monday, Central time). The office makes one promotion week per Monday (theme, note), features up to 5 businesses that asked for that week
-- and are in good standing, and publishes it. Requests are seen only by the business and the office (spotlight.manage).
create table promo_weeks (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  week_start date not null check (extract(isodow from week_start) = 1),
  theme text not null check (length(theme) between 1 and 80),
  note text check (length(note) <= 300),
  status text not null default 'draft' check (status in ('draft','published')),
  published_at timestamptz,
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (association_id, week_start)
);
create table promo_requests (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  business_id uuid not null references businesses(id) on delete cascade,
  week_start date not null check (extract(isodow from week_start) = 1),
  note text check (length(note) <= 200),
  status text not null default 'requested' check (status in ('requested','withdrawn','featured')),
  requested_by uuid references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, week_start)
);
create table promo_features (
  week_id uuid not null references promo_weeks(id) on delete cascade,
  business_id uuid not null references businesses(id) on delete cascade,
  added_by uuid references users(id),
  added_at timestamptz not null default now(),
  primary key (week_id, business_id)
);
alter table promo_weeks enable row level security;
alter table promo_requests enable row level security;
alter table promo_features enable row level security;
create policy pw_office on promo_weeks for all using (association_id = app.cur_assoc() and app.has_perm('spotlight.manage'))
  with check (association_id = app.cur_assoc() and app.has_perm('spotlight.manage'));
create policy pr_read on promo_requests for select using (association_id = app.cur_assoc() and (app.in_biz(business_id) or app.has_perm('spotlight.manage')));
create policy pr_ins on promo_requests for insert with check (association_id = app.cur_assoc() and app.biz_role(business_id) in ('owner','manager') and requested_by = app.uid());
create policy pr_upd on promo_requests for update using (association_id = app.cur_assoc() and (app.biz_role(business_id) in ('owner','manager') or app.has_perm('spotlight.manage')))
  with check (association_id = app.cur_assoc() and (app.biz_role(business_id) in ('owner','manager') or app.has_perm('spotlight.manage')));
create policy pf_office on promo_features for all using (app.has_perm('spotlight.manage') and exists (select 1 from promo_weeks w where w.id = week_id))
  with check (app.has_perm('spotlight.manage') and exists (select 1 from promo_weeks w where w.id = week_id));

-- The published week running today (Central time) and its featured businesses still in good standing, for signed-in people.
create function app.current_promotion() returns table(week_id uuid, week_start date, theme text, note text, business_id uuid, business_name text, slug text, services text)
language sql stable security definer set search_path = public as $$
  select w.id, w.week_start, w.theme, w.note, b.id, b.display_name, b.slug, coalesce(nullif(b.services_text, ''), b.summary)
  from promo_weeks w join associations a on a.id = w.association_id
  left join promo_features f on f.week_id = w.id
  left join businesses b on b.id = f.business_id and app.biz_listed(b.id)
  where app.uid() is not null and w.association_id = app.cur_assoc() and w.status = 'published'
    and (now() at time zone a.time_zone)::date between w.week_start and w.week_start + 6
  order by f.added_at $$;
revoke all on function app.current_promotion() from public;
select app.grant_runtime();
