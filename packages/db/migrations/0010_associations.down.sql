-- Refuses when more than one association exists, so separated networks are never merged by a rollback.
do $$ begin
  if (select count(*) from associations) > 1 then raise exception 'refusing to roll back: more than one association exists'; end if;
end $$;
drop policy if exists bm_assoc on business_members;
drop policy if exists ara_assoc on admin_role_assignments;
drop policy if exists ara_staff_read on admin_role_assignments;
drop policy users_self on users;
create policy users_self on users using (id = app.uid() or app.has_perm('members.read')) with check (id = app.uid() or app.has_perm('members.read'));
drop function if exists app.user_in_assoc(uuid);
drop function if exists app.biz_in_assoc(uuid);
drop function if exists app.platform_staff();
drop function if exists app.outbox_put(uuid,text,text,text,text,text,text,boolean,bigint,text,text);
do $$
declare t text;
begin
  foreach t in array array['businesses','membership_plans','membership_applications','memberships','posts','events','listings','moderation_reports'] loop
    execute format('drop policy if exists assoc_scope on %I', t);
    execute format('drop trigger if exists %I on %I', t || '_assoc', t);
    execute format('drop trigger if exists %I on %I', t || '_assoc_frozen', t);
    execute format('alter table %I drop column association_id', t);
  end loop;
end $$;
alter table audit_log drop column association_id;
drop index if exists membership_plans_assoc_key;
alter table membership_plans add constraint membership_plans_key_key unique (key);
drop function if exists app.inherit_assoc();
drop function if exists app.freeze_assoc();
drop function if exists app.my_associations();
drop function if exists app.assoc_by_domain(text);
drop function if exists app.assoc_by_slug(text);
drop function if exists app.active_delegation();
create or replace function app.has_perm(perm text) returns boolean language sql stable security definer set search_path = public as $$
  select app.mfa_ok() and app.uid() is not null and exists (
    select 1 from admin_role_assignments a join admin_roles r on r.id = a.role_id
    where a.user_id = app.uid() and a.revoked_at is null and ('*' = any(r.permissions) or perm = any(r.permissions))) $$;
create or replace function app.is_admin() returns boolean language sql stable security definer set search_path = public as $$
  select app.mfa_ok() and app.uid() is not null and exists (select 1 from admin_role_assignments where user_id = app.uid() and revoked_at is null) $$;
create or replace function app.biz_listed(b uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from businesses x join memberships m on m.business_id = x.id
    where x.id = b and x.status = 'active' and m.status in ('active','past_due','grace')) $$;
create or replace function app.active_member() returns boolean language sql stable security definer set search_path = public as $$
  select app.uid() is not null and exists (
    select 1 from business_members bm join memberships m on m.business_id = bm.business_id join businesses b on b.id = bm.business_id
    where bm.user_id = app.uid() and bm.status = 'active' and b.status = 'active' and m.status in ('active','past_due','grace')) $$;
alter table admin_role_assignments drop column association_id;
delete from admin_roles where key in ('platform_owner','association_owner','marketing_admin','education_admin','compliance_admin');
drop table association_delegations, association_invites, association_domains, association_fee_term_changes, associations;
drop function if exists app.cur_assoc();
-- Restore the original audit hash functions (rows written with an association would no longer verify, which is why
-- rollback refuses once a second association exists).
create or replace function app.audit_chain() returns trigger language plpgsql security definer set search_path = public as $$
declare p text;
begin
  perform pg_advisory_xact_lock(9001);
  new.id := nextval('audit_log_id_seq');
  select hash into p from audit_log order by id desc limit 1;
  new.prev_hash := coalesce(p, 'genesis');
  new.hash := encode(digest(new.prev_hash || '|' || to_char(new.at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US') || '|' || coalesce(new.actor_user_id::text,'') || '|' ||
     new.actor_kind || '|' || new.action || '|' || coalesce(new.target_type,'') || '|' || coalesce(new.target_id,'') || '|' ||
     coalesce(new.business_id::text,'') || '|' || new.detail::text, 'sha256'), 'hex');
  return new;
end $$;
create or replace function app.audit_verify() returns table(ok boolean, first_bad_id bigint) language plpgsql stable as $$
declare r record; p text := 'genesis'; h text;
begin
  for r in select * from audit_log order by id loop
    h := encode(digest(p || '|' || to_char(r.at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US') || '|' || coalesce(r.actor_user_id::text,'') || '|' || r.actor_kind || '|' || r.action || '|' ||
      coalesce(r.target_type,'') || '|' || coalesce(r.target_id,'') || '|' || coalesce(r.business_id::text,'') || '|' || r.detail::text, 'sha256'), 'hex');
    if r.prev_hash is distinct from p or r.hash is distinct from h then ok := false; first_bad_id := r.id; return next; return; end if;
    p := r.hash;
  end loop;
  ok := true; first_bad_id := null; return next;
end $$;
