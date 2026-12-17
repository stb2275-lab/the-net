-- RR-55: hosts saw blank names and businesses in the RSVP list, because users and business_members rows of other members are hidden by row security.
-- Names come through this definer, which answers only the event's host (app.event_owner) and staff with events.manage.
create function app.event_attendee_names(e uuid) returns table(registration_id uuid, name text, business text)
 language sql stable security definer set search_path = public as $$
 select r.id, coalesce(u.display_name, r.guest_name),
  (select b.display_name from business_members bm join businesses b on b.id = bm.business_id where bm.user_id = r.user_id and bm.status = 'active' limit 1)
 from event_registrations r left join users u on u.id = r.user_id
 where r.event_id = e and (app.event_owner(e) or app.has_perm('events.manage'))
$$;
select app.grant_runtime();
