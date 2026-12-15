delete from notification_event_defaults where event_key in ('intro.request','intro.made','listing.inquiry','listing.inquiry_reply','event.invite_reminder','partnership.proposed');
drop function if exists app.industry_report();
drop function if exists app.live_brand();
alter table events drop column if exists invite_reminders, drop column if exists last_invite_reminder_at;
alter table event_invites drop column if exists reminders, drop column if exists last_reminded_at;
drop table if exists association_partnerships, chapter_members, chapters, association_brand_versions, gov_bids, whiteboard_notes, whiteboards, listing_inquiries, intro_requests, saved_items, contact_messages;
drop function if exists app.board_ok(uuid);
