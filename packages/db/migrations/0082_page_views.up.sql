-- RR-89 (S25-0480, S25-0481, S25-0486): views of a member page and of a product or service page, for My Numbers.
-- Like link_clicks, no IP address is kept: a daily salted visitor hash counts each visitor once per page per Central day.
create table page_views (
  id bigserial primary key,
  association_id uuid not null references associations(id),
  business_id uuid not null references businesses(id) on delete cascade,
  kind text not null check (kind in ('profile', 'listing')),
  ref_id uuid not null,
  visitor_day_hash text not null,
  day date not null,
  created_at timestamptz not null default now(),
  unique (kind, ref_id, visitor_day_hash, day)
);
create index page_views_biz on page_views (business_id, day);
alter table page_views enable row level security;
create policy page_views_read on page_views for select using (association_id = app.cur_assoc() and app.in_biz(business_id));
select app.grant_runtime();
