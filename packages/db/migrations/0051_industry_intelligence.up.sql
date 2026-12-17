-- Industry intelligence for administrators (EIE specification EI-19). Totals by industry only, for people who hold finance.read. Revenue is what
-- members reported, added up as entered (Steven 2026-12-17); contracts and collections are not tracked.
create or replace function app.industry_intelligence(f date, t date) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare a uuid := app.cur_assoc(); out jsonb;
begin
  if not app.has_perm('finance.read') then raise exception 'forbidden' using errcode = '42501'; end if;
  with biz as (
    select b.id, b.primary_industry_id ind, b.city, b.region, m.status ms, m.started_at, m.canceled_at
    from businesses b left join memberships m on m.business_id = b.id
    where (a is null or b.association_id = a)),
  ind as (select i.id, i.name_en name from industries i),
  rev as (select b.ind, sum(r.amount_cents)::bigint amt, count(*)::int n from revenue_reports r join biz b on b.id = r.business_id
    where r.earned_on between f and t and (a is null or r.association_id = a) group by 1),
  refs as (select fb.ind fi, tb.ind ti, count(*)::int n from referrals r join biz fb on fb.id = r.referring_business_id join biz tb on tb.id = r.receiving_business_id
    where (r.created_at at time zone 'America/Chicago')::date between f and t and (a is null or r.association_id = a) group by 1,2),
  revpairs as (select fb.ind fi, tb.ind ti, count(*)::int n, sum(r.amount_cents)::bigint amt from revenue_reports r join biz tb on tb.id = r.business_id join biz fb on fb.id = r.from_business_id
    where r.earned_on between f and t and (a is null or r.association_id = a) group by 1,2),
  pipe as (select b.ind, count(*)::int n, coalesce(sum(o.value_cents),0)::bigint v from crm_opportunities o join biz b on b.id = o.business_id where o.status = 'open' group by 1),
  evt as (select b.ind, count(distinct er.id)::int n, count(distinct b.id)::int bz from event_registrations er
    join business_members bm on bm.user_id = er.user_id and bm.status = 'active' join biz b on b.id = bm.business_id
    where er.status = 'confirmed' and (er.created_at at time zone 'America/Chicago')::date between f and t group by 1),
  gov as (select b.ind, count(*)::int n, coalesce(sum(g.award_value_cents),0)::bigint v from gov_bids g join biz b on b.id = g.business_id
    where g.status = 'awarded' and (g.updated_at at time zone 'America/Chicago')::date between f and t and (a is null or g.association_id = a) group by 1),
  grn as (select b.ind, count(*)::int n, coalesce(sum(g.award_cents),0)::bigint v from grant_projects g join biz b on b.id = g.business_id
    where g.decision = 'awarded' and coalesce(g.decision_on, (g.updated_at at time zone 'America/Chicago')::date) between f and t and (a is null or g.association_id = a) group by 1),
  mem as (select ind,
    count(*) filter (where ms in ('active','past_due','grace'))::int active,
    count(*) filter (where started_at is not null and (started_at at time zone 'America/Chicago')::date between f and t and ms is not null)::int joined,
    count(*) filter (where started_at is not null and (started_at at time zone 'America/Chicago')::date < f and (canceled_at is null or (canceled_at at time zone 'America/Chicago')::date >= f))::int at_start,
    count(*) filter (where canceled_at is not null and (canceled_at at time zone 'America/Chicago')::date between f and t and (started_at at time zone 'America/Chicago')::date < f)::int ended
    from biz group by 1)
  select jsonb_build_object(
    'industries', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name,
        'active', coalesce(m.active,0), 'joined', coalesce(m.joined,0), 'atStart', coalesce(m.at_start,0), 'ended', coalesce(m.ended,0),
        'revenueCents', coalesce(rv.amt,0), 'revenueReports', coalesce(rv.n,0),
        'referralsOut', coalesce((select sum(n) from refs where fi = i.id),0), 'referralsIn', coalesce((select sum(n) from refs where ti = i.id),0),
        'pipelineOpen', coalesce(p.n,0), 'pipelineCents', coalesce(p.v,0), 'eventRegistrations', coalesce(e.n,0), 'eventBusinesses', coalesce(e.bz,0),
        'govAwards', coalesce(g.n,0), 'govAwardCents', coalesce(g.v,0), 'grantAwards', coalesce(gr.n,0), 'grantAwardCents', coalesce(gr.v,0)) order by i.name)
      from ind i left join mem m on m.ind = i.id left join rev rv on rv.ind = i.id left join pipe p on p.ind = i.id left join evt e on e.ind = i.id
      left join gov g on g.ind = i.id left join grn gr on gr.ind = i.id), '[]'::jsonb),
    'unassigned', jsonb_build_object('active', coalesce((select active from mem where ind is null),0)),
    'referralPairs', coalesce((select jsonb_agg(jsonb_build_object('from', fi, 'to', ti, 'n', n) order by n desc) from refs where fi is not null and ti is not null), '[]'::jsonb),
    'revenuePairs', coalesce((select jsonb_agg(jsonb_build_object('from', fi, 'to', ti, 'n', n, 'amountCents', amt) order by amt desc) from revpairs where fi is not null and ti is not null), '[]'::jsonb),
    'cities', coalesce((select jsonb_agg(jsonb_build_object('city', city, 'region', region, 'active', n) order by n desc, city) from
      (select coalesce(nullif(city,''),'City not given') city, coalesce(region,'') region, count(*)::int n from biz where ms in ('active','past_due','grace') group by 1,2) c), '[]'::jsonb)
  ) into out;
  return out;
end $$;
select app.grant_runtime();
