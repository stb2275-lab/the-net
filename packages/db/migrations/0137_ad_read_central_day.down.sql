drop policy ad_r on ad_placements;
create policy ad_r on ad_placements for select using (app.has_perm('ads.manage') or created_by = app.uid() or (business_id is not null and app.in_biz(business_id))
  or (status = 'approved' and current_date between starts_on and ends_on));
