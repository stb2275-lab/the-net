drop table launch_requests;
drop function app.launch_candidates(text);
drop function app.launch_eligible(uuid);
delete from notification_event_defaults where event_key='event.launch';
update events set kind='community' where kind='anniversary';
alter table events drop constraint events_kind_check;
alter table events add constraint events_kind_check check(kind in ('networking','grand_opening','ribbon_cutting','product_launch','seminar','workshop','webinar','training','conference','trade_show','community','member_appreciation','virtual_meeting','industry'));
select app.grant_runtime();
