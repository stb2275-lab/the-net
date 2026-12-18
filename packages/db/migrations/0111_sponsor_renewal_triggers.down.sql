update notification_event_defaults set email = 'immediate' where event_key = 'sponsor.renewal';
drop function if exists app.sponsor_renewal_due(uuid);
drop function if exists app.sponsor_renewal_days();
drop table if exists sponsor_renewal_settings;
