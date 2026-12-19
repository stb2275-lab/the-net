-- V30 port (0057 event invite isolation, Steven 19 December 2026: V30 is the governing spec). Event registrations, invites and invite
-- sends have no association column, so nothing kept them inside one association. A restrictive rule now ties each row to an event in the
-- caller's association. The invite audience function answered for any event id and any caller; it now answers only for the event's host
-- (app.event_owner), only for a published event that has not ended, and only with members of the event's own association.
-- City matching is exact (case-insensitive). The old body compared b.city with the parameter named city, which PostgreSQL read as the
-- column itself, so the City audience matched every member; parameters are now referenced by position.
create or replace function app.event_in_assoc(e uuid) returns boolean language sql stable security definer set search_path = public as $$
  select app.cur_assoc() is null or exists (select 1 from events x where x.id = e and x.association_id = app.cur_assoc()) $$;

create policy er_association_scope on event_registrations as restrictive for all using (app.event_in_assoc(event_id)) with check (app.event_in_assoc(event_id));
create policy ei_association_scope on event_invites as restrictive for all using (app.event_in_assoc(event_id)) with check (app.event_in_assoc(event_id));
create policy eis_association_scope on event_invite_sends as restrictive for all using (app.event_in_assoc(event_id)) with check (app.event_in_assoc(event_id));

create or replace function app.invite_audience(e uuid, aud text, industry integer, city text, picked uuid[]) returns setof uuid
language sql stable security definer set search_path = public as $$
  select distinct u.id from events cur
  join businesses b on b.association_id = cur.association_id and b.status = 'active'
  join memberships m on m.business_id = b.id and m.status in ('active','past_due','grace')
  join business_members bm on bm.business_id = b.id and bm.status = 'active'
  join users u on u.id = bm.user_id
  where cur.id = e and (app.cur_assoc() is null or cur.association_id = app.cur_assoc()) and cur.status = 'published' and cur.ends_at > now()
    and app.event_owner(e)
    and u.status = 'active' and u.id <> app.uid()
    and not exists (select 1 from business_members own where own.business_id = cur.organizer_business_id and own.user_id = u.id and own.status = 'active')
    and not app.blocked_between(app.uid(), u.id)
    and app.pref(u.id, 'event.invite', 'in_app') <> 'off'
    and case aud
      when 'selected' then u.id = any($5)
      when 'followers' then exists (select 1 from follows f where f.follower_id = u.id and ((f.target_type = 'business' and f.target_id = cur.organizer_business_id) or (f.target_type = 'user' and f.target_id = app.uid())))
      when 'industry' then b.primary_industry_id = $3 or exists (select 1 from business_industries bi where bi.business_id = b.id and bi.industry_id = $3)
      when 'city' then lower(b.city) = lower($4)
      when 'attendees_of_past' then exists (select 1 from event_registrations r join events ev on ev.id = r.event_id
        where r.user_id = u.id and ev.association_id = cur.association_id and ev.organizer_business_id = cur.organizer_business_id and r.status = 'confirmed' and ev.id <> e)
      when 'network' then true
      else false end $$;
revoke all on function app.event_in_assoc(uuid), app.invite_audience(uuid, text, integer, text, uuid[]) from public;
select app.grant_runtime();
