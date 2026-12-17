delete from notification_event_defaults where event_key = 'report.monthly';
alter table sponsor_applications drop column if exists reports_authorized_at, drop column if exists reports_authorized_by, drop column if exists reports_authorized;
drop table if exists industry_leaders;
drop table if exists monthly_reports;
