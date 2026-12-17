-- P-01 Spotlight of the Month management: scheduling panel fields, statuses from draft to archived, up to 24 months ahead,
-- automatic publication at the scheduled time and automatic archiving of the previous spotlight with its content kept.
alter table spotlight_features drop constraint spotlight_features_status_check;
alter table spotlight_features add constraint spotlight_features_status_check check (status in ('draft','pending_approval','scheduled','published','expired','archived','withdrawn'));
alter table spotlight_features drop constraint spotlight_features_association_id_month_key;
alter table spotlight_features
  add column cover_url text check (cover_url ~ '^https://' and length(cover_url) <= 500),
  add column featured_listing_ids uuid[] not null default '{}' check (cardinality(featured_listing_ids) <= 12),
  add column publish_at timestamptz,
  add column expires_at timestamptz,
  add column show_web boolean not null default true,
  add column show_app boolean not null default true,
  add column social_channels text[] not null default '{}' check (social_channels <@ array['facebook','instagram','linkedin','x','tiktok','youtube','threads']::text[]),
  add column social_message text check (length(social_message) <= 500),
  add column allow_multiple boolean not null default false,
  add column submitted_by uuid references users(id), add column submitted_at timestamptz,
  add column approved_by uuid references users(id), add column approved_at timestamptz,
  add column expired_at timestamptz, add column archived_at timestamptz,
  add column updated_at timestamptz not null default now();
alter table spotlight_features add constraint spotlight_features_window check (expires_at is null or publish_at is null or expires_at > publish_at);
create index spotlight_features_due on spotlight_features(status, publish_at);

-- Existing rows: publication at the start of their month (Central time), expiry at the start of the next; a published row for a future month is scheduled.
update spotlight_features set publish_at = (month::timestamp at time zone 'America/Chicago'), expires_at = ((month + interval '1 month')::timestamp at time zone 'America/Chicago');
update spotlight_features set status = 'scheduled' where status = 'published' and publish_at > now();

drop policy sf_r on spotlight_features;
create policy sf_r on spotlight_features for select using (status in ('published','expired','archived') or app.has_perm('spotlight.manage') or app.in_biz(business_id));
drop policy sf_w on spotlight_features;
create policy sf_w on spotlight_features for all using (app.has_perm('spotlight.manage'))
  with check (app.has_perm('spotlight.manage') and (status not in ('scheduled','published') or app.has_perm('spotlight.publish')));

insert into notification_event_defaults(event_key, in_app, push, email, sms) values ('spotlight.published', 'immediate', 'off', 'off', 'off') on conflict do nothing;
select app.grant_runtime();
