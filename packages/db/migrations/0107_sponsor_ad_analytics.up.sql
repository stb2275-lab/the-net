-- RR-127 (S25-0346): sponsor analytics. A placement is counted as seen once per visitor per Central day when at least half of it was on
-- screen for one second (the same rule as post impressions). Clicks, questions asked through the placement and won deals with the people
-- who asked are counted from the existing records.
create table ad_impressions (
  id bigserial primary key,
  ad_id uuid not null references ad_placements(id) on delete cascade,
  day date not null,
  visitor_hash text not null,
  unique (ad_id, day, visitor_hash)
);
alter table ad_impressions enable row level security;
create policy adi_i on ad_impressions for insert with check (exists (select 1 from ad_placements a where a.id = ad_id and a.status = 'approved'));
create policy adi_r on ad_impressions for select using (exists (select 1 from ad_placements a where a.id = ad_id and (app.has_perm('ads.manage') or a.created_by = app.uid() or (a.business_id is not null and app.in_biz(a.business_id)))));

select app.grant_runtime();
