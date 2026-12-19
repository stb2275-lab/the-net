-- RR-174 (found at 00:30 UTC on 19 December 2026): the public read rule on ad_placements compared the run window with current_date, which is
-- the UTC day, so for six hours each night visitors saw yesterday's Central placements and not today's. RR-128 moved the API to Central
-- days; this moves the row rule too.
drop policy ad_r on ad_placements;
create policy ad_r on ad_placements for select using (app.has_perm('ads.manage') or created_by = app.uid() or (business_id is not null and app.in_biz(business_id))
  or (status = 'approved' and (now() at time zone 'America/Chicago')::date between starts_on and ends_on));
select app.grant_runtime();
