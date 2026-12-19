-- Steven, 19 Dec 2026 (storefront model): a member can feature a fellow member's product or service on its own THE NET page.
-- Up to six, only published listings of other businesses. Visitors see a featured item only while the listing itself is visible to them.
create table page_featured_listings (
  association_id uuid not null default app.cur_assoc() references associations(id),
  business_id uuid not null references businesses(id) on delete cascade,
  listing_id uuid not null references listings(id) on delete cascade,
  sort int not null default 0 check (sort between 0 and 5),
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (business_id, listing_id)
);
create index page_featured_listings_listing on page_featured_listings(listing_id);
alter table page_featured_listings enable row level security;
create policy assoc_scope on page_featured_listings as restrictive for all using (app.cur_assoc() is null or association_id = app.cur_assoc()) with check (association_id = app.cur_assoc());
-- Anyone may read the rows; the listing join applies the listing's own visibility, so a hidden listing never shows.
create policy pfl_r on page_featured_listings for select using (true);
create policy pfl_w on page_featured_listings for all using (app.biz_manage(business_id)) with check (app.biz_manage(business_id) and created_by = app.uid());

create or replace function app.featured_listing_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from listings l where l.id = new.listing_id and l.business_id <> new.business_id and l.status = 'published' and app.biz_listed(l.business_id)) then
    raise exception 'featured_listing_invalid' using errcode = 'check_violation';
  end if;
  if (select count(*) from page_featured_listings where business_id = new.business_id and listing_id <> new.listing_id) >= 6 then
    raise exception 'featured_listing_limit' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger page_featured_listings_guard before insert or update on page_featured_listings for each row execute function app.featured_listing_guard();
select app.grant_runtime();
