alter table grant_leads drop column if exists source_checked_at;
drop index if exists gov_bids_from_community;
alter table gov_bids drop column if exists community_opportunity_id, drop column if exists source_checked_at;
drop table if exists community_opportunities;
