-- RR-159 (C21-0204): attendance goes into the host's CRM. When a registrant who agreed to follow-up is checked in, the host business's
-- CRM contact for that person (made at registration by app.registration_lead, or made now) gets an activity "Attended <event> on <date>".
-- People of the host business itself are skipped, as at registration. Checking in again adds nothing.
create function app.attendance_crm() returns trigger language plpgsql security definer set search_path = public as $$
declare cid uuid; ev record; reg_biz uuid;
begin
  if new.checked_in_at is null or old.checked_in_at is not null or not new.followup_consent or new.status <> 'confirmed' then return new; end if;
  select id, title, organizer_business_id, starts_at into ev from events where id = new.event_id;
  if ev.id is null then return new; end if;
  if new.user_id is not null then
    if exists (select 1 from business_members where user_id = new.user_id and business_id = ev.organizer_business_id and status = 'active') then return new; end if;
    select bm.business_id into reg_biz from business_members bm where bm.user_id = new.user_id and bm.status = 'active' order by (bm.role = 'owner') desc, bm.business_id limit 1;
  end if;
  cid := app.crm_lead(ev.organizer_business_id, new.user_id, reg_biz, new.guest_name, new.guest_email, 'event', 'Attended: ' || ev.title);
  if cid is null then return new; end if;
  insert into crm_activities (business_id, contact_id, kind, body, actor_user_id)
    values (ev.organizer_business_id, cid, 'event', left('Attended ' || ev.title || ' on ' || to_char(ev.starts_at at time zone 'America/Chicago', 'FMMonth FMDD, YYYY'), 10000), new.checked_in_by);
  return new;
end $$;
revoke all on function app.attendance_crm() from public;
create trigger event_attendance_crm after update of checked_in_at on event_registrations for each row execute function app.attendance_crm();
select app.grant_runtime();
