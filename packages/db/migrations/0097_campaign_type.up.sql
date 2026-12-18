-- RR-112 (S25-0364 to S25-0372, matching member app R-118): an optional campaign type on CRM campaigns. Empty means no type.
alter table crm_campaigns add column campaign_type text check (campaign_type in ('product_launch', 'grand_opening', 'business_introduction', 'educational_video',
  'event_promotion', 'business_anniversary', 'community_initiative', 'special_offer', 'new_service_announcement'));

select app.grant_runtime();
