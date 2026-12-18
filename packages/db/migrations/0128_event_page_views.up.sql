-- RR-156 (S25-0305): visits to a public event page count like other page visits (one per visitor per Central day, a one-way daily code,
-- bots and the host's own people left out), so the host's event results can show visits and how many of them registered.
alter table page_views drop constraint page_views_kind_check;
alter table page_views add constraint page_views_kind_check check (kind in ('profile', 'listing', 'story_video', 'story_video_complete', 'post', 'sponsor', 'event'));
select app.grant_runtime();
