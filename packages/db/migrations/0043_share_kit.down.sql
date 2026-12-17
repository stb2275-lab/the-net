drop function if exists app.share_click(text);
drop table if exists share_links;
drop table if exists share_intents;
drop function if exists app.item_owner(uuid);
drop function if exists app.item_shareable(uuid);
alter table library_items drop column if exists withdrawn_reason, drop column if exists withdrawn_by, drop column if exists withdrawn_at;
