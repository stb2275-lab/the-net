-- RR-60: follower notices linked to /m/<user id>, which is not a page. Point existing ones at the notifications page; new ones link to the follower's business page.
update notifications set link = '/portal/notifications' where event_key = 'follower.new' and link ~ '^/m/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
select app.grant_runtime();
