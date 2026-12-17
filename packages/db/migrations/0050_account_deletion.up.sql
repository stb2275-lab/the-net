-- Account deletion requests (25-prompt specification Prompt 16, and the app stores' rule that an app offering sign-up lets people ask to delete
-- their account from inside it). A member asks from the website or the app; their other sessions end at once; an administrator who can suspend
-- members completes it. Completing removes the person's sign-in and personal details from the account. Business records stay with the business.
create table account_deletion_requests (
  id uuid primary key default gen_random_uuid(),
  association_id uuid references associations(id) default app.cur_assoc(),
  user_id uuid not null references users(id) on delete cascade,
  reason text check (length(reason) <= 1000),
  status text not null default 'requested' check (status in ('requested','completed','cancelled')),
  client text not null default 'web' check (client in ('web','mobile')),
  requested_at timestamptz not null default now(),
  cancelled_at timestamptz,
  completed_at timestamptz,
  completed_by uuid references users(id),
  office_note text check (length(office_note) <= 1000)
);
create unique index account_deletion_open on account_deletion_requests(user_id) where status = 'requested';
create index account_deletion_queue on account_deletion_requests(status, requested_at);

alter table account_deletion_requests enable row level security;
create policy adr_r on account_deletion_requests for select using (user_id = app.uid() or app.has_perm('members.suspend'));
create policy adr_i on account_deletion_requests for insert with check (user_id = app.uid() and status = 'requested');
-- The member may only cancel their own open request; completion goes through app.complete_account_deletion.
create policy adr_u on account_deletion_requests for update using (user_id = app.uid() and status = 'requested') with check (user_id = app.uid() and status = 'cancelled');

create or replace function app.complete_account_deletion(rid uuid, note text) returns uuid language plpgsql security definer set search_path = public as $$
declare r account_deletion_requests;
begin
  if not app.has_perm('members.suspend') then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into r from account_deletion_requests where id = rid for update;
  if r.id is null then return null; end if;
  if r.status <> 'requested' then raise exception 'not_open' using errcode = 'P0001'; end if;
  if app.cur_assoc() is not null and r.association_id is not null and r.association_id <> app.cur_assoc() then return null; end if;
  update users set status = 'deleted', deleted_at = now(), email = 'deleted-' || id || '@deleted.invalid', display_name = 'Former member',
    headline = null, avatar_asset_id = null, password_hash = null, email_verified_at = null, phone_verified_at = null where id = r.user_id;
  delete from user_mfa where user_id = r.user_id;
  delete from push_devices where user_id = r.user_id;
  delete from auth_tokens where user_id = r.user_id;
  delete from follows where follower_id = r.user_id or (target_type = 'user' and target_id = r.user_id);
  update sessions set revoked_at = now() where user_id = r.user_id and revoked_at is null;
  update business_members set status = 'removed' where user_id = r.user_id and status <> 'removed';
  update account_deletion_requests set status = 'completed', completed_at = now(), completed_by = app.uid(), office_note = note where id = rid;
  return r.user_id;
end $$;

-- Businesses where the person is the only active owner, so the office can arrange who keeps them before completing.
create or replace function app.sole_owned_businesses(u uuid) returns table(id uuid, name text) language sql stable security definer set search_path = public as $$
  select b.id, b.display_name from business_members bm join businesses b on b.id = bm.business_id
  where bm.user_id = u and bm.role = 'owner' and bm.status = 'active' and (u = app.uid() or app.has_perm('members.suspend'))
    and not exists (select 1 from business_members o where o.business_id = bm.business_id and o.role = 'owner' and o.status = 'active' and o.user_id <> u) $$;
select app.grant_runtime();
