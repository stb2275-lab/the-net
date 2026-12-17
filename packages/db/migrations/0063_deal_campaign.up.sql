-- RR-56 attempt 2: a deal's own campaign is kept in its own column, so the deal's source (event, social, spotlight, matchmaker...) is never overwritten.
alter table crm_opportunities add column campaign_id uuid references crm_campaigns(id) on delete set null;
create index crm_opportunities_campaign on crm_opportunities(campaign_id) where campaign_id is not null;
select app.grant_runtime();
