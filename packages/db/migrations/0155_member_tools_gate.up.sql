-- Click test W-01 (Steven, 19 December 2026 03:07 UTC: membership is paid; visitors and unpaid applicants get a preview, not the tools).
-- True for an active member (paid, past due, in grace or complimentary) or for anyone holding an office role in this association.
create or replace function app.member_tools_ok() returns boolean language sql stable security definer set search_path = public as $$
  select app.active_member() or (app.uid() is not null and exists (
    select 1 from admin_role_assignments a where a.user_id = app.uid() and a.revoked_at is null
      and (a.association_id is null or a.association_id = app.cur_assoc()))) $$;
select app.grant_runtime();
