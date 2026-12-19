drop function if exists app.spotlight_results(uuid);
delete from page_views where kind = 'spotlight';
alter table page_views drop constraint page_views_kind_check;
alter table page_views add constraint page_views_kind_check check (kind in ('profile', 'listing', 'story_video', 'story_video_complete', 'post', 'sponsor', 'event'));
select app.grant_runtime();
