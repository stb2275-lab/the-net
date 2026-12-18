-- RR-101. Verifier note on RR-98: the database now backs two API rules. Only community members reply to a community topic, and only a
-- moderator (community moderator, or content.moderate) changes a topic's lock, removal, or community. Also indexes for
-- app.possible_duplicates, which the applications list runs for every waiting application.
create function app.reply_allowed(did uuid) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select d.community_id is null or app.community_member(d.community_id) from discussions d where d.id = did), false)
$$;
create policy dr_i_comm on discussion_replies as restrictive for insert with check (app.reply_allowed(discussion_id));

create function app.discussion_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if app.uid() is null then return new; end if;
  if (new.locked is distinct from old.locked or new.removed_at is distinct from old.removed_at or new.removed_by is distinct from old.removed_by
      or new.community_id is distinct from old.community_id)
     and not (app.has_perm('content.moderate') or (old.community_id is not null and app.community_mod(old.community_id))) then
    raise exception 'moderators only' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger discussion_guard before update on discussions for each row execute function app.discussion_guard();

create index businesses_name_key on businesses (app.name_key(display_name));
create index businesses_legal_key on businesses (app.name_key(legal_name)) where legal_name is not null;
create index businesses_site_key on businesses (app.site_key(website)) where website is not null;
create index users_email_canon on users (app.email_key(email::text));
create index users_phone_key on users (phone_e164) where phone_e164 is not null;
select app.grant_runtime();
