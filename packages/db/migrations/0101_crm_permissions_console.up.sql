-- RR-118 (PROMPT 18 S25-0598): a security administrator can end another administrator's break-glass access grant early. A grant can only
-- ever be ended: once written, nothing else about it changes, and an ended grant stays ended.
create policy aag_revoke on admin_access_grants for update using (app.has_perm('security.manage')) with check (app.has_perm('security.manage'));
create function app.access_grant_end_only() returns trigger language plpgsql as $$
begin
  if new.admin_user_id is distinct from old.admin_user_id or new.business_id is distinct from old.business_id or new.reason is distinct from old.reason
     or new.expires_at is distinct from old.expires_at or new.created_at is distinct from old.created_at
     or (old.revoked_at is not null and new.revoked_at is distinct from old.revoked_at) or new.revoked_at is null then
    raise exception 'access_grant_end_only' using errcode = '22023';
  end if;
  return new;
end $$;
create trigger admin_access_grants_end_only before update on admin_access_grants for each row execute function app.access_grant_end_only();

select app.grant_runtime();
