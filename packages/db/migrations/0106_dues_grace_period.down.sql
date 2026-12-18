drop function if exists app.member_dues_grace(uuid);
drop function if exists app.apply_dues_grace();
alter table membership_settings drop column if exists grace_days;
