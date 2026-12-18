-- RR-169 (verifier note on RR-165): the partner a registration came through is fixed once recorded; under the runtime role nobody
-- can repoint it, so a host cannot move a registration to another partner and send that partner a lead.
create or replace function app.registration_consent_guard() returns trigger language plpgsql as $$
begin
  if current_user <> 'thenet_app' then return new; end if;
  if (new.followup_consent, new.partner_followup_consent, new.consent_record_id) is distinct from (old.followup_consent, old.partner_followup_consent, old.consent_record_id)
     and old.user_id is distinct from app.uid() then
    raise exception 'only the member who registered can change their follow-up consent' using errcode = '42501';
  end if;
  if new.partner_link_id is distinct from old.partner_link_id then
    raise exception 'the partner link of a registration cannot change' using errcode = '42501';
  end if;
  return new;
end $$;
select app.grant_runtime();
