drop function if exists app.possible_duplicates(uuid);
drop function if exists app.site_key(text);
drop function if exists app.name_key(text);
create or replace function app.email_exists(e citext) returns boolean language sql stable security definer set search_path = public as $$
  select exists(select 1 from users where email = e) $$;
drop index if exists users_email_norm;
drop function if exists app.email_key(text);
