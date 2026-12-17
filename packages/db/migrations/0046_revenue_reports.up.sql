-- Member-to-Member Revenue, simple form (Steven 2026-12-17 04:07, 04:08, 04:18): members report revenue they generated from a relationship with a
-- member they met in THE NET. No contracts, retainers, matching or confirmation. The reports are added up as they are, information only, and the
-- network total shows on the front page. The total is shown once at least three businesses have reported, so no single business's figure shows.
create table revenue_reports (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  business_id uuid not null references businesses(id) on delete cascade,
  from_business_id uuid not null references businesses(id) on delete cascade,
  amount_cents bigint not null check (amount_cents > 0 and amount_cents <= 100000000000),
  currency text not null default 'USD' check (currency = 'USD'),
  earned_on date not null check (earned_on >= date '2000-01-01'),
  note text check (length(note) <= 500),
  reported_by uuid not null references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (business_id <> from_business_id)
);
create index revenue_reports_biz on revenue_reports(business_id, earned_on desc);
create index revenue_reports_from on revenue_reports(from_business_id);
create trigger revenue_reports_touch before update on revenue_reports for each row execute function app.touch();

alter table revenue_reports enable row level security;
create policy assoc_scope on revenue_reports as restrictive for all using (app.cur_assoc() is null or association_id = app.cur_assoc()) with check (association_id = app.cur_assoc());
-- A business sees and edits only its own reports.
create policy rr_r on revenue_reports for select using (app.in_biz(business_id));
create policy rr_i on revenue_reports for insert with check (reported_by = app.uid() and app.in_biz(business_id) and app.active_member() and app.biz_listed(from_business_id));
create policy rr_u on revenue_reports for update using (app.in_biz(business_id)) with check (app.in_biz(business_id));
create policy rr_d on revenue_reports for delete using (app.in_biz(business_id));

-- Revenue other members report as coming from their relationship with this business: totals only.
create or replace function app.revenue_given(b uuid) returns table(amount_cents bigint, reports int, businesses int) language sql stable security definer set search_path = public as $$
  select coalesce(sum(amount_cents),0)::bigint, count(*)::int, count(distinct business_id)::int from revenue_reports
  where from_business_id = b and app.in_biz(b) and (app.cur_assoc() is null or association_id = app.cur_assoc()) $$;

-- The network tally for the front page: everything members reported, added up as reported.
create or replace function app.revenue_network() returns table(amount_cents bigint, reports int, businesses int, since date) language sql stable security definer set search_path = public as $$
  select case when count(distinct business_id) >= 3 then coalesce(sum(amount_cents),0)::bigint end, count(*)::int, count(distinct business_id)::int, min(earned_on)
  from revenue_reports where (app.cur_assoc() is null or association_id = app.cur_assoc()) $$;
select app.grant_runtime();
