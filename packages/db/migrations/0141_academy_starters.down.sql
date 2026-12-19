-- Removes only the loader. Starter courses stay as records; the office archives them if they are not wanted.
drop trigger if exists academy_starters on associations;
drop function if exists app.academy_starters_on_assoc();
drop function if exists app.academy_load_starters(uuid);
drop function if exists app.academy_starter_content();
drop index if exists courses_starter_key;
alter table courses drop column if exists starter_key;
