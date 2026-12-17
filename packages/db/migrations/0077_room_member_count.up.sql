-- RR-82: the member count on a collaboration room is shown to anyone who can see the room, not only its members.
-- Member rows stay private to the room; only the number leaves the function, and only for a room the caller can see.
create function app.room_member_count(r uuid) returns int language sql stable security definer set search_path = public as $$
  select case when exists (select 1 from collab_rooms x where x.id = r and (app.active_member() and (x.open_to_join or x.created_by = app.uid()) or app.has_perm('communities.manage')))
    or app.room_member(r) then (select count(*)::int from collab_room_members where room_id = r) end $$;
revoke all on function app.room_member_count(uuid) from public;
select app.grant_runtime();
