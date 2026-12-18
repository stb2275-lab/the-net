-- RR-165 (audit E-22): after the event, the host thanks the guests who came and sends the short survey. One row per event records
-- when each was sent and to how many people, so the host screen can show it and the same step is not sent twice.
create table event_followups (
  event_id uuid primary key references events(id) on delete cascade,
  thanks_message text check (char_length(thanks_message) between 3 and 600),
  thanks_sent_at timestamptz,
  thanks_count int not null default 0,
  survey_sent_at timestamptz,
  survey_count int not null default 0
);
alter table event_followups enable row level security;
create policy ef_owner on event_followups for all using (app.event_owner(event_id)) with check (app.event_owner(event_id));
insert into notification_event_defaults values ('event.followup','immediate','immediate','off','off') on conflict (event_key) do nothing;

-- Verifier note on RR-159/RR-162: the host may update a registration (check-in, waitlist), but only the member who registered
-- may change their own follow-up consent. Runtime role only, like room_task_guard.
create function app.registration_consent_guard() returns trigger language plpgsql as $$
begin
  if current_user <> 'thenet_app' then return new; end if;
  if (new.followup_consent, new.partner_followup_consent, new.consent_record_id) is distinct from (old.followup_consent, old.partner_followup_consent, old.consent_record_id)
     and old.user_id is distinct from app.uid() then
    raise exception 'only the member who registered can change their follow-up consent' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger registration_consent_guard before update on event_registrations for each row execute function app.registration_consent_guard();
select app.grant_runtime();
