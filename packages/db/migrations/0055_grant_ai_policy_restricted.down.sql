alter table grant_projects drop constraint if exists grant_projects_ai_policy_check;
update grant_projects set ai_policy = 'disclosure_required' where ai_policy = 'restricted';
alter table grant_projects add constraint grant_projects_ai_policy_check check (ai_policy in ('unknown','allowed','disclosure_required','prohibited'));
select app.grant_runtime();
