-- A member reads the names of the people they blocked; users row security otherwise hides other members' rows.
create function app.my_blocks() returns table(user_id uuid, display_name text, blocked_at timestamptz) language sql stable security definer set search_path=public as $$
  select b.blocked_user_id, case when u.deleted_at is null then u.display_name end, b.created_at
  from blocks b left join users u on u.id = b.blocked_user_id where b.user_id = app.uid() order by b.created_at desc
$$;
revoke all on function app.my_blocks() from public;
grant execute on function app.my_blocks() to thenet_app;
select app.grant_runtime();
