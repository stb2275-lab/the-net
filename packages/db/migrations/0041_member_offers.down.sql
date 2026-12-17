delete from notification_event_defaults where event_key in ('offer.claimed','offer.redeemed');
drop table if exists offer_claims;
drop function if exists app.offer_owner(uuid);
drop function if exists app.offer_claims_used(uuid);
drop table if exists member_offers;
