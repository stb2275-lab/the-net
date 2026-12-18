drop index if exists posts_pinned;
alter table posts drop constraint posts_pin_check;
alter table posts drop column pin_until;
alter table posts drop column pinned_by;
alter table posts drop column pinned_at;
