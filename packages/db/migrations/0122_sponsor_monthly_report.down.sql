drop function if exists app.sponsor_month_report(uuid, date, date);
alter table page_views drop constraint page_views_kind_check;
alter table page_views add constraint page_views_kind_check check (kind in ('profile', 'listing', 'story_video', 'story_video_complete', 'post')) not valid;
