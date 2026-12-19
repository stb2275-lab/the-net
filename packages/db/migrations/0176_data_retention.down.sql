drop function if exists app.retention_set(text, int, text);
drop function if exists app.retention_apply(text);
drop function if exists app.retention_plan(jsonb);
drop function if exists app.retention_count(text, int);
drop table if exists retention_policies;
select app.grant_runtime();
