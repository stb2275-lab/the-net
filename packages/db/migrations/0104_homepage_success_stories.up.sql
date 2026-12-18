-- RR-122 (PROMPT 23 S25-0778): the homepage section Business success stories, shown, hidden, ordered and renamed like the other sections.
alter table homepage_sections drop constraint homepage_sections_key_check;
alter table homepage_sections add constraint homepage_sections_key_check check (key in ('tally', 'spotlight', 'members', 'find', 'products', 'posts', 'stories', 'communities', 'events', 'how', 'features', 'join'));
select app.grant_runtime();
