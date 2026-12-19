-- Click test P2-W01: owners and managers hear when THE NET approves or turns down a testimonial for their page.
insert into notification_event_defaults(event_key,in_app,push,email,sms) values('testimonial.reviewed','immediate','off','off','off') on conflict do nothing;
select app.grant_runtime();
