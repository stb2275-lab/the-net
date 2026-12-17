-- Grant Agent V4 package AI-use values are Unknown, Allowed, Restricted and Prohibited. Restricted replaces disclosure required so the website matches the package and the app.
alter table grant_projects drop constraint if exists grant_projects_ai_policy_check;
update grant_projects set ai_policy = 'restricted' where ai_policy = 'disclosure_required';
alter table grant_projects add constraint grant_projects_ai_policy_check check (ai_policy in ('unknown','allowed','restricted','prohibited'));
select app.grant_runtime();
