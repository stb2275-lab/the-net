drop function if exists app.membership_activity(uuid, date, date);
delete from page_views where kind in ('story_video', 'story_video_complete', 'post');
alter table page_views drop constraint page_views_kind_check;
alter table page_views add constraint page_views_kind_check check (kind in ('profile', 'listing'));
