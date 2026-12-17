-- Network-wide Member-to-Member Revenue for administrators (EIE specification EI-17), with filters by city, state, country, chapter, business
-- category (top-level industry), industry, verification status and member tenure. finance.read only. Revenue is what members reported, added
-- up as entered (Steven 2026-12-17); nothing is matched or confirmed.
create or replace function app.network_revenue(f date, t date, flt jsonb) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare a uuid := app.cur_assoc(); out jsonb;
begin
  if not app.has_perm('finance.read') then raise exception 'forbidden' using errcode = '42501'; end if;
  with biz as (
    select b.id, b.display_name, b.city, b.region, b.country, b.primary_industry_id ind, coalesce(i.parent_id, i.id) cat, b.verification_status ver,
      m.status ms, m.started_at, m.canceled_at,
      case when m.started_at is null then null
        when m.started_at > (t::timestamp - interval '6 months') then 'under_6m' when m.started_at > (t::timestamp - interval '12 months') then '6_12m'
        when m.started_at > (t::timestamp - interval '24 months') then '1_2y' else 'over_2y' end tenure
    from businesses b left join memberships m on m.business_id = b.id left join industries i on i.id = b.primary_industry_id
    where (a is null or b.association_id = a)
      and (flt->>'city' is null or lower(b.city) = lower(flt->>'city'))
      and (flt->>'state' is null or lower(b.region) = lower(flt->>'state'))
      and (flt->>'country' is null or upper(b.country) = upper(flt->>'country'))
      and (flt->>'industry' is null or b.primary_industry_id = (flt->>'industry')::int)
      and (flt->>'category' is null or coalesce(i.parent_id, i.id) = (flt->>'category')::int)
      and (flt->>'verification' is null or b.verification_status = flt->>'verification')
      and (flt->>'chapter' is null or exists (select 1 from chapter_members cm where cm.business_id = b.id and cm.chapter_id = (flt->>'chapter')::uuid))),
  fb as (select * from biz where flt->>'tenure' is null or tenure = flt->>'tenure'),
  rr as (select r.* from revenue_reports r join fb on fb.id = r.business_id where r.earned_on between f and t and (a is null or r.association_id = a)),
  pairs as (select business_id, from_business_id, count(distinct date_trunc('month', earned_on)) months, sum(amount_cents) amt from rr group by 1,2),
  per as (select fb.id, fb.display_name, fb.city, fb.region, fb.ind, count(rr.id)::int n, coalesce(sum(rr.amount_cents),0)::bigint amt
    from fb join rr on rr.business_id = fb.id group by 1,2,3,4,5)
  select jsonb_build_object(
    'revenueCents', coalesce((select sum(amount_cents) from rr),0)::bigint,
    'reports', (select count(*) from rr)::int,
    'reportingBusinesses', (select count(distinct business_id) from rr)::int,
    'active', (select count(*) from fb where ms in ('active','past_due','grace'))::int,
    'recurringPairs', (select count(*) from pairs where months >= 2)::int,
    'recurringCents', coalesce((select sum(amt) from pairs where months >= 2),0)::bigint,
    'atStart', (select count(*) from fb where started_at is not null and (started_at at time zone 'America/Chicago')::date < f and (canceled_at is null or (canceled_at at time zone 'America/Chicago')::date >= f))::int,
    'ended', (select count(*) from fb where canceled_at is not null and (canceled_at at time zone 'America/Chicago')::date between f and t and (started_at at time zone 'America/Chicago')::date < f)::int,
    'canceledInPeriod', (select count(*) from fb where canceled_at is not null and (canceled_at at time zone 'America/Chicago')::date between f and t)::int,
    'byState', coalesce((select jsonb_agg(jsonb_build_object('state', st, 'active', act, 'revenueCents', amt) order by act desc, st) from
      (select coalesce(nullif(fb.region,''),'State not given') st, count(*) filter (where fb.ms in ('active','past_due','grace'))::int act, coalesce(sum(p.amt),0)::bigint amt
       from fb left join per p on p.id = fb.id group by 1) s), '[]'::jsonb),
    'byCity', coalesce((select jsonb_agg(x order by (x->>'active')::int desc, x->>'city') from (select jsonb_build_object('city', coalesce(nullif(city,''),'City not given'), 'state', coalesce(region,''), 'active', count(*) filter (where ms in ('active','past_due','grace'))) x
      from fb group by coalesce(nullif(city,''),'City not given'), coalesce(region,'')) s), '[]'::jsonb),
    'byCategory', coalesce((select jsonb_agg(x order by (x->>'active')::int desc, x->>'category') from (select jsonb_build_object('category', coalesce(c.name_en,'Industry not given'), 'active', count(*) filter (where fb.ms in ('active','past_due','grace')),
        'revenueCents', coalesce(sum(p.amt),0)) x from fb left join industries c on c.id = fb.cat left join per p on p.id = fb.id group by coalesce(c.name_en,'Industry not given')) s), '[]'::jsonb),
    'businesses', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.display_name, 'city', p.city, 'state', p.region, 'industry', i.name_en, 'reports', p.n, 'revenueCents', p.amt) order by p.amt desc)
      from (select * from per order by amt desc limit 200) p left join industries i on i.id = p.ind), '[]'::jsonb)
  ) into out;
  return out;
end $$;
select app.grant_runtime();
