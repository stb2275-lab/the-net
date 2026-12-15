drop function if exists app.queue_notification_delivery(uuid), app.has_consent(uuid, text), app.pref(uuid, text, text);
alter table users drop column if exists phone_verified_at, drop column if exists phone_e164;
drop table if exists notification_event_defaults;
