drop table if exists moderation_appeals, moderation_actions, moderation_reports, messages, conversation_members, conversations,
  post_stats, mutes, blocks, follows, saved_posts, comments, reactions, poll_votes, poll_options, post_mentions, post_hashtags, post_media, posts cascade;
drop function if exists app.blocked_between(uuid, uuid), app.in_conversation(uuid), app.post_stats_bump(), app.repost_stats();
