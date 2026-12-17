delete from notification_event_defaults where event_key = 'privacy.request';
drop function if exists app.privacy_apply_correction(uuid);
drop function if exists app.privacy_account_snapshot(uuid);
drop function if exists app.privacy_subject_verified(uuid);
drop policy if exists privacy_staff_review on privacy_requests;
drop policy if exists privacy_staff_read on privacy_requests;
drop policy if exists privacy_self_create on privacy_requests;
drop policy if exists privacy_self_read on privacy_requests;
create policy pr_self on privacy_requests using (user_id = app.uid() or app.has_perm('support.manage')) with check (user_id = app.uid() or app.has_perm('support.manage'));
alter table businesses drop column if exists match_discovery_enabled;
alter table privacy_requests drop constraint if exists privacy_export_pair;
alter table privacy_requests drop column if exists resolution_note, drop column if exists correction, drop column if exists export_expires_at,
  drop column if exists export_enc, drop column if exists fulfilled_at, drop column if exists subject_verified_at;
