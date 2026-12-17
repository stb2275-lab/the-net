drop table if exists grant_feed_cache, grant_feeds, grant_leads, grant_reports, grant_partners, grant_risks, grant_measures, grant_reviews, grant_forms, grant_documents;
alter table grant_expenses drop column if exists source_id, drop column if exists status, drop column if exists funding;
alter table grant_projects drop column if exists jurisdiction, drop column if exists min_award_cents, drop column if exists indirect_authority, drop column if exists funding_type;
update grant_projects set source_kind = 'manual' where source_kind in ('csv','feed');
alter table grant_projects drop constraint grant_projects_source_kind_check;
alter table grant_projects add constraint grant_projects_source_kind_check check (source_kind in ('manual','grants_gov'));
