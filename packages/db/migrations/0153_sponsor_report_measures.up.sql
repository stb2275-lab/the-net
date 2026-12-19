-- RR-193 (sponsor program plan Section 5 and build list items 5 and 7): the measures the monthly sponsor report did not carry yet.
-- Member offers claimed, reach at sponsored THE NET events, introductions, business members report doing with the sponsor (only once
-- three or more members have reported, as the existing privacy rule requires) and package delivery. Counts only, never names.
create function app.sponsor_program_measures(biz uuid, f date, t date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  fs timestamptz := (f::timestamp at time zone 'America/Chicago');
  ts timestamptz := ((t + 1)::timestamp at time zone 'America/Chicago');
  reporters int; out jsonb;
begin
  -- The monthly report job runs as the owner role (session_user is not the runtime role); every web and app request runs as thenet_app.
  if session_user = 'thenet_app' and not (app.biz_manage(biz) or app.has_perm('ads.manage') or app.has_perm('sponsors.manage')) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if not exists (select 1 from businesses where id = biz and association_id = app.cur_assoc()) then return null; end if;
  select count(distinct r.business_id) into reporters from revenue_reports r where r.from_business_id = biz and r.earned_on between f and t;
  with ev as (select e.id from events e where biz = any(e.sponsor_business_ids) and e.network_event and e.status in ('published','completed')
    and e.starts_at >= fs and e.starts_at < ts and e.association_id = app.cur_assoc())
  select jsonb_build_object(
    'offersClaimed', (select count(*) from offer_claims c join member_offers o on o.id = c.offer_id where o.business_id = biz and c.status <> 'void' and c.claimed_at >= fs and c.claimed_at < ts),
    'sponsoredEvents', (select count(*) from ev),
    'eventRegistrations', (select coalesce(sum(r.quantity), 0) from event_registrations r where r.event_id in (select id from ev) and r.status = 'confirmed'),
    'eventCheckIns', (select count(*) from event_registrations r where r.event_id in (select id from ev) and r.status = 'confirmed' and r.checked_in_at is not null),
    'introductionsProposed', (select count(*) from sponsor_introductions i where i.sponsor_business_id = biz and i.created_at >= fs and i.created_at < ts),
    'acceptedIntroductions', (select count(*) from sponsor_introductions i where i.sponsor_business_id = biz and i.status = 'accepted' and i.answered_at >= fs and i.answered_at < ts),
    'memberReporters', reporters,
    'memberReportedCents', case when reporters >= 3 then (select coalesce(sum(r.amount_cents), 0) from revenue_reports r where r.from_business_id = biz and r.earned_on between f and t) end,
    'deliverablesDone', (select count(*) from sponsor_deliverables d join sponsor_agreements g on g.id = d.agreement_id where g.business_id = biz and g.status in ('active','ended')
      and g.starts_on <= t and g.ends_on >= f and d.completed_at is not null and d.completed_at < ts),
    'deliverablesTotal', (select count(*) from sponsor_deliverables d join sponsor_agreements g on g.id = d.agreement_id where g.business_id = biz and g.status in ('active','ended')
      and g.starts_on <= t and g.ends_on >= f)
  ) into out;
  return out;
end $$;
revoke all on function app.sponsor_program_measures(uuid, date, date) from public;
select app.grant_runtime();
