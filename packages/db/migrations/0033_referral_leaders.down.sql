drop policy if exists b3_approve_u on bring_three_invites;
drop table if exists referral_highlight_events;
drop table if exists referral_highlights;
drop table if exists member_referral_credits;
delete from notification_event_defaults where event_key in ('referral.credit', 'referral.highlight');
alter table membership_applications drop column if exists bring_three_invite_id, drop column if exists referral_source, drop column if exists referred_by_business_id;
drop function if exists app.referrer_in_standing(text, uuid);
