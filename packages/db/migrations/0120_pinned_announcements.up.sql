-- RR-143 (C21-0033): pinned announcements. The office (content.moderate) pins a published post to the top of the feed, with an optional
-- last day (Central). At most three posts are pinned at once; an expired pin no longer shows or counts.
alter table posts add column pinned_at timestamptz;
alter table posts add column pinned_by uuid references users(id);
alter table posts add column pin_until date;
alter table posts add constraint posts_pin_check check ((pinned_at is null) = (pinned_by is null) and (pin_until is null or pinned_at is not null));
create index posts_pinned on posts(pinned_at desc) where pinned_at is not null;

select app.grant_runtime();
