-- RR-227 (C21-0186): Spotlight results. A visit to a Spotlight story on the website counts like other page visits
-- (one per visitor per Central day, a one-way daily code, bots and the business's own people left out).
-- Questions come from page_inquiries (page 'spotlight', feature_id). A deal counts as won from the Spotlight when the
-- business marks a CRM opportunity won for a contact who first asked through that Spotlight before the win.
alter table page_views drop constraint page_views_kind_check;
alter table page_views add constraint page_views_kind_check check (kind in ('profile', 'listing', 'story_video', 'story_video_complete', 'post', 'sponsor', 'event', 'spotlight'));

create function app.spotlight_results(fid uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare biz uuid; fs date; out jsonb;
begin
  select f.business_id into biz from spotlight_features f where f.id = fid and f.association_id = app.cur_assoc();
  if biz is null then return null; end if;
  if not (app.biz_role(biz) in ('owner', 'manager') or app.has_perm('spotlight.manage')) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  fs := (now() at time zone 'America/Chicago')::date - 6;
  with asked as (
    select q.crm_contact_id, min(q.created_at) first_at from page_inquiries q
    where q.feature_id = fid and q.page = 'spotlight' and q.business_id = biz group by q.crm_contact_id
  ), won as (
    select o.id, o.value_cents from crm_opportunities o join asked a on a.crm_contact_id = o.contact_id
    where o.business_id = biz and o.status = 'won' and o.won_at >= a.first_at
  )
  select jsonb_build_object(
    'featureId', fid,
    'views', (select count(*) from page_views where kind = 'spotlight' and ref_id = fid),
    'views7', (select count(*) from page_views where kind = 'spotlight' and ref_id = fid and day >= fs),
    'visitors', (select count(distinct visitor_day_hash) from page_views where kind = 'spotlight' and ref_id = fid),
    'questions', (select count(*) from page_inquiries where feature_id = fid and page = 'spotlight' and business_id = biz),
    'questions7', (select count(*) from page_inquiries where feature_id = fid and page = 'spotlight' and business_id = biz
       and created_at >= (fs::timestamp at time zone 'America/Chicago')),
    'wonDeals', (select count(*) from won),
    'wonValueCents', (select coalesce(sum(value_cents), 0) from won)
  ) into out;
  return out;
end $$;
revoke all on function app.spotlight_results(uuid) from public;
select app.grant_runtime();
