alter table grant_documents drop column if exists page_count, drop column if exists page_limit, drop column if exists valid_until;
alter table grant_forms drop column if exists field_map;
alter table grant_risks drop column if exists trigger_text;
alter table grant_projects drop column if exists indirect_exclusions, drop column if exists indirect_base;
alter table grant_measures drop column if exists frequency, drop column if exists denominator, drop column if exists goal;
select app.grant_runtime();
