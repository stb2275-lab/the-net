-- Member-to-Member Revenue metrics by reporting period (EI-14). Revenue other members report from their relationship with a business stays
-- totals only: the business sees sums and counts for a date range and by month, never the other members' report rows.
create or replace function app.revenue_given_range(b uuid, f date, t date) returns table(amount_cents bigint, reports int, businesses int) language sql stable security definer set search_path = public as $$
  select coalesce(sum(amount_cents),0)::bigint, count(*)::int, count(distinct business_id)::int from revenue_reports
  where from_business_id = b and app.in_biz(b) and earned_on between f and t and (app.cur_assoc() is null or association_id = app.cur_assoc()) $$;
create or replace function app.revenue_given_months(b uuid, f date, t date) returns table(month date, amount_cents bigint, reports int) language sql stable security definer set search_path = public as $$
  select date_trunc('month', earned_on)::date, coalesce(sum(amount_cents),0)::bigint, count(*)::int from revenue_reports
  where from_business_id = b and app.in_biz(b) and earned_on between f and t and (app.cur_assoc() is null or association_id = app.cur_assoc())
  group by 1 order by 1 $$;
select app.grant_runtime();
