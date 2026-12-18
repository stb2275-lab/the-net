drop trigger if exists admin_access_grants_end_only on admin_access_grants;
drop function if exists app.access_grant_end_only();
drop policy if exists aag_revoke on admin_access_grants;
