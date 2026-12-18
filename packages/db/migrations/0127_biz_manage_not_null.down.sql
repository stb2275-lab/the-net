create or replace function app.biz_manage(b uuid) returns boolean language sql stable as $$ select app.biz_role(b) in ('owner','manager') $$;
