-- RR-151 (C21-0128): weekly networking recommendations notice, in-app by default.
insert into notification_event_defaults values ('networking.weekly', 'immediate', 'off', 'off', 'off') on conflict do nothing;
select app.grant_runtime();
