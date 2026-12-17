-- RR-67 (V8 0048, simple form): a member inquiry or booking request gives the seller a reply task in its CRM, assigned to the owner
-- (or a manager), due in one day, and closed when the seller answers or the sender withdraws. An identical request from the same
-- member for the same listing on the same Central day is recorded once.
alter table listing_inquiries add column request_digest text check (request_digest is null or request_digest ~ '^[0-9a-f]{64}$');
alter table listing_inquiries add column request_day date;
create unique index listing_inquiries_request_retry on listing_inquiries (listing_id, from_user_id, request_day, request_digest) where request_digest is not null;

create function app.member_inquiry_followup() returns trigger language plpgsql security definer set search_path = public as $$
declare assignee uuid; listing_name text;
begin
  if tg_op = 'INSERT' then
    -- Member sessions may only file their own requests; system jobs and imports run without a member.
    if app.uid() is not null and new.from_user_id is distinct from app.uid() then raise exception 'invalid inquiry context' using errcode = '42501'; end if;
    select l.name into listing_name from listings l where l.id = new.listing_id and l.business_id = new.business_id;
    select user_id into assignee from business_members where business_id = new.business_id and status = 'active' and role in ('owner', 'manager') order by (role = 'owner') desc, user_id limit 1;
    if listing_name is not null and assignee is not null then
      insert into crm_tasks (business_id, title, due_at, assigned_to, origin, dedupe_key, created_by)
        values (new.business_id, left('Reply to member ' || case when new.kind = 'booking' then 'booking request' else 'inquiry' end || ': ' || listing_name, 300), now() + interval '1 day',
          assignee, 'storefront', 'member-inquiry:' || new.id, new.from_user_id)
        on conflict (dedupe_key) do nothing;
    end if;
    return new;
  end if;
  if new.status is distinct from old.status and new.status in ('replied', 'booked', 'declined', 'closed', 'withdrawn') then
    update crm_tasks set status = case when new.status = 'withdrawn' then 'canceled' else 'done' end, completed_at = now()
      where business_id = new.business_id and dedupe_key = 'member-inquiry:' || new.id and status = 'open';
  end if;
  return new;
end $$;
revoke all on function app.member_inquiry_followup() from public;
create trigger member_inquiry_followup_insert after insert on listing_inquiries for each row execute function app.member_inquiry_followup();
create trigger member_inquiry_followup_update after update of status on listing_inquiries for each row execute function app.member_inquiry_followup();
select app.grant_runtime();
