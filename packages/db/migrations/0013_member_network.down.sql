delete from notification_event_defaults where event_key in ('one_to_one.request','quote.received','exchange.response','discussion.reply');
drop table if exists exchange_responses, exchange_posts, resources, discussion_replies, discussions, jobs, quote_responses, quote_requests, one_to_ones;
