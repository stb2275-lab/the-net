-- RR-173 (LP-0024, Spotlight Network Website Layout Plan 5): member page cards. A podcast clip card names the show, the episode, its length
-- and links to the clip; an event photos card shows a photo link with the event name and date. Links only (https), no uploads. Up to
-- six of each kind per business. Anyone reads them where the business page is listed; the owner and managers add and remove them.
create table page_cards (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  business_id uuid not null references businesses(id) on delete cascade,
  kind text not null check (kind in ('podcast', 'event_photos')),
  title text not null check (char_length(title) between 2 and 160),
  url text not null check (url ~ '^https://' and char_length(url) <= 500),
  show_name text check (show_name is null or char_length(show_name) between 2 and 120),
  length_seconds int check (length_seconds is null or length_seconds between 1 and 36000),
  event_date date,
  created_by uuid not null references users(id),
  created_at timestamptz not null default now(),
  constraint page_cards_kind_fields check (
    (kind = 'podcast' and show_name is not null and length_seconds is not null and event_date is null)
    or (kind = 'event_photos' and event_date is not null and show_name is null and length_seconds is null))
);
create index page_cards_business on page_cards(business_id, kind, created_at);
alter table page_cards enable row level security;
create policy pc_r on page_cards for select using (app.biz_listed(business_id) or app.in_biz(business_id));
create policy pc_w on page_cards for all using (app.biz_manage(business_id)) with check (app.biz_manage(business_id));
select app.grant_runtime();
