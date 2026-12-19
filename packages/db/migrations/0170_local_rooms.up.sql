-- RR-219 (C21-0042 local networking channels): a collaboration room can be a local room for one city. Any active member can open one,
-- and members see the local rooms for the cities their businesses are in first.
alter table collab_rooms add column city text check (city is null or length(city) between 2 and 80);
alter table collab_rooms drop constraint collab_rooms_kind_check;
alter table collab_rooms add constraint collab_rooms_kind_check check (kind in ('industry', 'project', 'pairing', 'local'));
alter table collab_rooms add constraint collab_rooms_local_city check (kind <> 'local' or city is not null);
create index collab_rooms_city on collab_rooms (association_id, lower(city)) where kind = 'local';
select app.grant_runtime();
