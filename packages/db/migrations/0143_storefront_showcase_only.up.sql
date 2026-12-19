-- Steven, 19 Dec 2026: no member money runs through THE NET and visitors are not sent off to members' own websites.
-- Storefronts showcase products and services; every button keeps the buyer on THE NET (quote, booking, consultation, information),
-- and each request lands as an inquiry in the member's Inquiries and Bookings and CRM. Existing website links stay stored but are never shown, and are cleared when the listing is next saved.
update listings set primary_action = case when kind in ('service','consultation') then 'book_now' else 'request_information' end
 where primary_action in ('buy_now','visit_website');
update listings set secondary_actions = array(select x from unnest(secondary_actions) x where x not in ('buy_now','visit_website'))
 where secondary_actions && array['buy_now','visit_website'];
alter table listings drop constraint listings_check2;
alter table listings drop constraint listings_check3;
alter table listings drop constraint listings_primary_action_check;
alter table listings add constraint listings_primary_action_check check (primary_action in ('request_quote','book_now','schedule_consultation','request_information'));
alter table listings add constraint listings_secondary_actions_on_site check (secondary_actions <@ array['request_quote','book_now','schedule_consultation','request_information']);
select app.grant_runtime();
