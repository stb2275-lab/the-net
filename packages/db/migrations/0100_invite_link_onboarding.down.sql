drop function if exists app.onboarding_overview();
drop function if exists app.link_applications(uuid);
alter table businesses drop column if exists social_links;
drop function if exists app.all_https(text[]);
