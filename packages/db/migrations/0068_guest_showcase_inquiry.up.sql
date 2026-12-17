-- RR-65 (V8 0042, simple form): a visitor who is not signed in can ask a member business about a public product or service.
-- The request becomes a CRM contact (tagged unverified guest, no marketing consent), a note and a review task for the business owner.
-- No identity, member status or marketing consent is asserted for a guest.
create table showcase_guest_inquiries (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null references associations(id),
  business_id uuid not null references businesses(id) on delete cascade,
  listing_id uuid not null references listings(id) on delete cascade,
  crm_contact_id uuid references crm_contacts(id) on delete set null,
  guest_name text not null check (length(guest_name) between 1 and 120),
  guest_email citext not null check (length(guest_email::text) <= 254),
  message text not null check (length(message) between 5 and 2000),
  consent_text text not null,
  request_digest text not null,
  request_day date not null,
  created_at timestamptz not null default now(),
  unique (listing_id, request_digest, request_day)
);
create index showcase_guest_inquiries_biz on showcase_guest_inquiries (business_id, created_at desc);
alter table showcase_guest_inquiries enable row level security;
create policy guest_showcase_read on showcase_guest_inquiries for select using (association_id = app.cur_assoc() and app.biz_role(business_id) in ('owner', 'manager', 'sales_rep'));

create function app.capture_guest_showcase_inquiry(lid uuid, n text, e text, msg text, consent boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare seller uuid; network uuid; listing_name text; owner_id uuid; cid uuid; rid uuid; fingerprint text; request_date date;
begin
  n := trim(n); e := lower(trim(e)); msg := trim(msg);
  if consent is distinct from true or n is null or length(n) not between 1 and 120 or e is null or length(e) > 254
    or e !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' or msg is null or length(msg) not between 5 and 2000 then return null; end if;
  if app.control('publishing.public_paused') then return null; end if;
  select l.business_id, l.association_id, l.name into seller, network, listing_name
    from listings l where l.id = lid and l.association_id = app.cur_assoc() and l.status = 'published'
      and l.visibility = 'public' and l.availability <> 'unavailable' and app.biz_in_assoc(l.business_id) and app.biz_listed(l.business_id);
  if seller is null then return null; end if;
  select user_id into owner_id from business_members where business_id = seller and role = 'owner' and status = 'active' order by user_id limit 1;
  if owner_id is null then return null; end if;
  -- One request at a time per seller and email; the same request on the same Central day is recorded once.
  perform pg_advisory_xact_lock(hashtextextended(seller::text || ':' || e, 0));
  request_date := (now() at time zone 'America/Chicago')::date;
  fingerprint := encode(digest(jsonb_build_array(e, n, msg)::text, 'sha256'), 'hex');
  if exists (select 1 from showcase_guest_inquiries where listing_id = lid and request_digest = fingerprint and request_day = request_date) then
    return jsonb_build_object('businessId', seller, 'created', false);
  end if;
  select id into cid from crm_contacts where business_id = seller and email = e::citext and archived_at is null and merged_into is null order by created_at limit 1;
  if cid is null then
    insert into crm_contacts (business_id, first_name, email, source, source_detail, owner_user_id, created_by, tags, email_ok, sms_ok)
      values (seller, n, e, 'storefront', 'listing:' || lid, owner_id, owner_id, array['public inquiry', 'unverified guest'], false, false) returning id into cid;
  end if;
  insert into showcase_guest_inquiries (association_id, business_id, listing_id, crm_contact_id, guest_name, guest_email, message, consent_text, request_digest, request_day)
    values (network, seller, lid, cid, n, e, msg, 'I agree that this business may contact me about this request. This is not consent to marketing messages.', fingerprint, request_date)
    returning id into rid;
  insert into crm_activities (business_id, contact_id, kind, body, owner_user_id)
    values (seller, cid, 'note', 'Unverified public inquiry for ' || listing_name || '. Contact requested about this inquiry only. ' || msg, owner_id);
  insert into crm_tasks (business_id, contact_id, title, due_at, assigned_to, dedupe_key)
    values (seller, cid, left('Reply to public inquiry: ' || listing_name, 300), now() + interval '1 day', owner_id, 'guest-showcase:' || rid);
  return jsonb_build_object('businessId', seller, 'created', true, 'listingName', listing_name);
end $$;
insert into notification_event_defaults values ('listing.guest_inquiry', 'immediate', 'off', 'immediate', 'off') on conflict do nothing;
select app.grant_runtime();
