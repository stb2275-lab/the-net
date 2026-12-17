drop trigger if exists grant_project_deal on grant_projects;
drop trigger if exists gov_bid_deal on gov_bids;
drop function if exists app.grant_deal();
drop function if exists app.bid_deal();
drop function if exists app.bid_deal_for(gov_bids);
drop function if exists app.grant_deal_for(grant_projects);
drop function if exists app.crm_track_deal(uuid, text, text, jsonb, text, uuid, uuid, text, bigint, date, text, text, text);
alter table crm_opportunities drop column if exists grant_project_id, drop column if exists gov_bid_id;
