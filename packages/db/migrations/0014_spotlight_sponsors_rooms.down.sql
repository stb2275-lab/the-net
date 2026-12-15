delete from notification_event_defaults where event_key in ('spotlight.update','sponsor.decision','pairing.new','library.approval');
drop table if exists pairings, collab_room_posts, collab_room_members, collab_rooms, sponsor_applications, sponsor_tiers, shares, library_items, spotlight_features, spotlight_interviews;
drop function if exists app.room_member(uuid);
