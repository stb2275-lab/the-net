-- RR-69: notices sent before this change link to website paths that never existed. Point them at the pages that hold the same thing.
update notifications set link = '/portal/network?tab=meetings' where link = '/portal/one-to-ones';
update notifications set link = '/portal/network?tab=quotes' where link like '/portal/quotes/%';
update notifications set link = '/portal/network?tab=discussions' where link like '/portal/discussions/%';
update notifications n set link = '/portal/network?tab=' || case when p.kind = 'barter' then 'barter' else 'wanted' end
  from exchange_posts p where n.link = '/portal/exchange/' || p.id::text;
update notifications set link = '/portal/network?tab=wanted' where link like '/portal/exchange/%';
update notifications set link = '/portal/governance?tab=ads' where link = '/portal/ads';
update notifications set link = '/portal/governance?tab=board' where link = '/portal/board';
update notifications set link = '/portal/governance?tab=credentials' where link = '/portal/credentials';
update notifications set link = '/portal/governance?tab=policy' where link = '/portal/policy';
update notifications set link = '/portal/governance?tab=groupbuy' where link = '/portal/group-buying';
update notifications set link = '/portal/governance?tab=recognition' where link = '/portal/recognition';
update notifications set link = '/portal/classroom?tab=mentors' where link = '/portal/mentorship';
update notifications set link = '/portal/messages?id=' || substr(link, 11) where link like '/messages/%';
update notifications set link = '/portal/appeal/' || substr(link, 21) where link like '/account/moderation/%';
update notifications set link = '/portal/crm' where link = '/crm/tasks' or link like '/crm/tasks/%';
update notifications set link = '/portal/numbers' where link like '/portal/impact/%';
update notifications set link = '/portal/rooms?id=' || substr(link, 15) where link like '/portal/rooms/%';
update notifications set link = '/portal/classroom?id=' || substr(link, 19) where link like '/portal/classroom/%';
update notifications set link = '/portal/referrals' where link like '/portal/referrals/%';
