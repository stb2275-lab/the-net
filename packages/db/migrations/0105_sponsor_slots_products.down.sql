alter table ad_placements drop constraint ad_placements_slot_check;
alter table ad_placements add constraint ad_placements_slot_check check (slot in ('home', 'feed', 'events', 'directory_footer', 'newsletter'));
alter table sponsor_agreements drop constraint sponsor_agreements_slot_check;
alter table sponsor_agreements add constraint sponsor_agreements_slot_check check (slot in ('network', 'home', 'feed', 'events', 'directory_footer', 'newsletter'));
