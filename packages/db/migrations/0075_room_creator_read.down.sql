drop policy if exists cr_r on collab_rooms;
create policy cr_r on collab_rooms for select using (app.active_member() and (open_to_join or app.room_member(id)) or app.has_perm('communities.manage'));
