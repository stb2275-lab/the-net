-- RR-78: the member who opens a collaboration room can read it, so an invite-only room (open_to_join false) can be created.
-- Before this the insert's returning clause and the host row check both needed the creator to be a room member already.
drop policy if exists cr_r on collab_rooms;
create policy cr_r on collab_rooms for select using (app.active_member() and (open_to_join or app.room_member(id) or created_by = app.uid()) or app.has_perm('communities.manage'));
select app.grant_runtime();
