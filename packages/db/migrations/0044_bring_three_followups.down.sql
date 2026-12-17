drop function if exists app.b3_suppressed(text, text);
drop function if exists app.b3_digits(text);
drop table if exists bring_three_suppressions;
drop table if exists bring_three_settings;
alter table bring_three_invites drop column if exists paused_at, drop column if exists opted_out_at, drop column if exists replied_at;
