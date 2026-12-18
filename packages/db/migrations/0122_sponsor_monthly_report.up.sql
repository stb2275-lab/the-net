-- RR-145 (EIE-0467, EIE-0469, EIE-0475, EIE-0478, EIE-0481, EIE-0482): monthly sponsor performance report.
-- Sponsor profile page visits are counted like member page visits (one daily visitor code, no address kept).
-- The report gives counts only, never names or email addresses, so the office (ads.manage) can weigh a renewal on documented results.
-- A won deal counts once: it is credited to the placement through which that person first asked a question, before the deal was won.
alter table page_views drop constraint page_views_kind_check;
alter table page_views add constraint page_views_kind_check check (kind in ('profile', 'listing', 'story_video', 'story_video_complete', 'post', 'sponsor'));

create function app.sponsor_month_report(biz uuid, f date, t date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  fs timestamptz := (f::timestamp at time zone 'America/Chicago');
  ts timestamptz := ((t + 1)::timestamp at time zone 'America/Chicago');
  out jsonb;
begin
  if not (app.biz_manage(biz) or app.has_perm('ads.manage')) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if not exists (select 1 from businesses where id = biz and association_id = app.cur_assoc()) then return null; end if;
  with won as (
    select o.id, o.value_cents, (select q.ad_id from page_inquiries q join ad_placements a on a.id = q.ad_id and a.business_id = biz
        where q.business_id = biz and q.ad_id is not null and q.crm_contact_id = o.contact_id and q.created_at <= o.won_at
        order by q.created_at limit 1) ad_id
    from crm_opportunities o where o.business_id = biz and o.status = 'won' and o.won_at >= fs and o.won_at < ts
  ), credited as (select * from won where ad_id is not null)
  select jsonb_build_object(
    'sponsorPageVisits', (select count(*) from page_views where business_id = biz and kind = 'sponsor' and day between f and t),
    'memberPageVisits', (select count(*) from page_views where business_id = biz and kind = 'profile' and day between f and t),
    'productViews', (select count(*) from page_views where business_id = biz and kind = 'listing' and day between f and t),
    'productInquiries', (select count(*) from showcase_guest_inquiries where business_id = biz and created_at >= fs and created_at < ts),
    'sponsorPageQuestions', (select count(*) from page_inquiries where business_id = biz and page = 'sponsor' and created_at >= fs and created_at < ts),
    'wonDeals', (select count(*) from credited),
    'wonValueCents', (select coalesce(sum(value_cents), 0) from credited),
    'placements', coalesce((select jsonb_agg(jsonb_build_object(
        'id', a.id, 'headline', a.headline, 'slot', a.slot, 'status', a.status,
        'startsOn', to_char(a.starts_on, 'YYYY-MM-DD'), 'endsOn', to_char(a.ends_on, 'YYYY-MM-DD'),
        'impressions', (select count(*) from ad_impressions i where i.ad_id = a.id and i.day between f and t),
        'clicks', (select count(*) from ad_clicks c where c.ad_id = a.id and c.day between f and t),
        'inquiries', (select count(*) from page_inquiries q where q.ad_id = a.id and q.business_id = biz and q.created_at >= fs and q.created_at < ts),
        'conversions', (select count(*) from credited w where w.ad_id = a.id),
        'conversionValueCents', (select coalesce(sum(w.value_cents), 0) from credited w where w.ad_id = a.id)
      ) order by a.starts_on, a.created_at) from ad_placements a where a.business_id = biz and a.starts_on <= t and a.ends_on >= f), '[]'::jsonb)
  ) into out;
  return out;
end $$;
revoke all on function app.sponsor_month_report(uuid, date, date) from public;
select app.grant_runtime();
