delete from homepage_sections where key = 'stories';
alter table homepage_sections drop constraint homepage_sections_key_check;
alter table homepage_sections add constraint homepage_sections_key_check check (key in ('tally', 'spotlight', 'members', 'find', 'products', 'posts', 'communities', 'events', 'how', 'features', 'join'));
