delete from collab_rooms where kind = 'local';
drop index if exists collab_rooms_city;
alter table collab_rooms drop constraint collab_rooms_local_city;
alter table collab_rooms drop constraint collab_rooms_kind_check;
alter table collab_rooms add constraint collab_rooms_kind_check check (kind in ('industry', 'project', 'pairing'));
alter table collab_rooms drop column city;
select app.grant_runtime();
