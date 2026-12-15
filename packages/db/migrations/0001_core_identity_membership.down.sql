-- Rolls back the initial schema. Only valid on an empty database: it refuses when member records exist.
do $$ begin
  if exists (select 1 from users limit 1) then raise exception 'Refusing to drop core tables that contain member records'; end if;
end $$;
drop view if exists public_people;
drop table if exists privacy_requests, consent_records, audit_log, subscription_acceptances, memberships, membership_applications,
  plan_entitlements, membership_plans, admin_access_grants, business_members, business_industries, businesses,
  admin_role_assignments, admin_roles, auth_tokens, sessions, user_mfa, users, industries cascade;
drop schema if exists app cascade;
