drop policy if exists er_association_scope on event_registrations;
drop policy if exists ei_association_scope on event_invites;
drop policy if exists eis_association_scope on event_invite_sends;
drop function if exists app.event_in_assoc(uuid);
create or replace function app.invite_audience(e uuid, aud text, industry int, city text, picked uuid[]) returns setof uuid
language sql stable security definer set search_path = public as $$
  select distinct u.id from users u
  join business_members bm on bm.user_id = u.id and bm.status = 'active'
  join memberships m on m.business_id = bm.business_id and m.status in ('active','past_due','grace')
  join businesses b on b.id = bm.business_id and b.status = 'active'
  where u.status = 'active' and u.id <> app.uid()
    and not exists (select 1 from events ev where ev.id = e and bm.business_id = ev.organizer_business_id)
    and not app.blocked_between(app.uid(), u.id)
    and app.pref(u.id, 'event.invite', 'in_app') <> 'off'
    and case aud
      when 'selected' then u.id = any(picked)
      when 'followers' then exists (select 1 from follows f join events ev on ev.id = e where f.follower_id = u.id and ((f.target_type = 'business' and f.target_id = ev.organizer_business_id) or (f.target_type = 'user' and f.target_id = app.uid())))
      when 'industry' then b.primary_industry_id = industry or exists (select 1 from business_industries bi where bi.business_id = b.id and bi.industry_id = industry)
      when 'city' then b.city ilike city
      when 'attendees_of_past' then exists (select 1 from event_registrations r join events ev on ev.id = r.event_id join events cur on cur.id = e
        where r.user_id = u.id and ev.organizer_business_id = cur.organizer_business_id and r.status = 'confirmed' and ev.id <> e)
      when 'network' then true
      else false end
$$;
