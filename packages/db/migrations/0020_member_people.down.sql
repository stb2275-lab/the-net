alter table events drop constraint events_kind_check;
alter table events add constraint events_kind_check check (kind in ('networking','grand_opening','product_launch','seminar','workshop','webinar','training','conference',
  'trade_show','community','member_appreciation','virtual_meeting','industry'));
drop function if exists app.member_people();
