delete from notification_event_defaults where event_key = 'spotlight.published';
drop policy sf_w on spotlight_features;
create policy sf_w on spotlight_features for all using (app.has_perm('spotlight.manage')) with check (app.has_perm('spotlight.manage') and (status <> 'published' or app.has_perm('spotlight.publish')));
drop policy sf_r on spotlight_features;
create policy sf_r on spotlight_features for select using (status = 'published' or app.has_perm('spotlight.manage') or app.in_biz(business_id));
update spotlight_features set status = 'published' where status in ('scheduled','expired','archived');
update spotlight_features set status = 'draft' where status = 'pending_approval';
drop index spotlight_features_due;
alter table spotlight_features drop constraint spotlight_features_window;
alter table spotlight_features drop column cover_url, drop column featured_listing_ids, drop column publish_at, drop column expires_at, drop column show_web, drop column show_app,
  drop column social_channels, drop column social_message, drop column allow_multiple, drop column submitted_by, drop column submitted_at, drop column approved_by, drop column approved_at,
  drop column expired_at, drop column archived_at, drop column updated_at;
alter table spotlight_features drop constraint spotlight_features_status_check;
alter table spotlight_features add constraint spotlight_features_status_check check (status in ('draft','published','withdrawn'));
alter table spotlight_features add constraint spotlight_features_association_id_month_key unique (association_id, month);
