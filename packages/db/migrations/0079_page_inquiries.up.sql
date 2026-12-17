-- RR-86 (S25-0403, S25-0404, S25-0412): a visitor asks a member business a question from its storytelling page (/m/<slug>),
-- from a Spotlight page, or after scanning the member page QR code. The question becomes a lead in that business's CRM:
-- a contact (source directory, spotlight or qr), a note and a reply task, like the guest showcase inquiry (0068).
-- Contact is about this request only; no marketing consent is recorded.
create table page_inquiries (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null references associations(id),
  business_id uuid not null references businesses(id) on delete cascade,
  page text not null check (page in ('profile', 'spotlight')),
  feature_id uuid references spotlight_features(id) on delete set null,
  via text not null default 'page' check (via in ('page', 'qr')),
  crm_contact_id uuid references crm_contacts(id) on delete set null,
  from_user_id uuid references users(id) on delete set null,
  guest_name text not null check (length(guest_name) between 1 and 120),
  guest_email citext not null check (length(guest_email::text) <= 254),
  message text not null check (length(message) between 5 and 2000),
  consent_text text not null,
  request_digest text not null,
  request_day date not null,
  created_at timestamptz not null default now(),
  unique (business_id, page, request_digest, request_day)
);
create index page_inquiries_biz on page_inquiries (business_id, created_at desc);
alter table page_inquiries enable row level security;
create policy page_inquiry_read on page_inquiries for select using (association_id = app.cur_assoc() and app.biz_role(business_id) in ('owner', 'manager', 'sales_rep'));

create function app.capture_page_inquiry(biz uuid, fid uuid, how text, n text, e text, msg text, consent boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare network uuid; bname text; owner_id uuid; cid uuid; rid uuid; fingerprint text; request_date date; pg text; src text; detail text; who uuid := app.uid();
begin
  n := trim(n); e := lower(trim(e)); msg := trim(msg);
  if consent is distinct from true or n is null or length(n) not between 1 and 120 or e is null or length(e) > 254
    or e !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' or msg is null or length(msg) not between 5 and 2000 then return null; end if;
  if app.control('publishing.public_paused') then return null; end if;
  if fid is not null then
    -- A Spotlight page: a published (or past) spotlight shown on the website.
    select f.business_id into biz from spotlight_features f where f.id = fid and f.association_id = app.cur_assoc()
      and f.status in ('published', 'expired', 'archived') and f.interview_id is not null and f.show_web;
    pg := 'spotlight'; src := 'spotlight'; detail := 'Spotlight page'; how := 'page';
  else
    pg := 'profile';
    if how = 'qr' then src := 'qr'; detail := 'Member page QR code'; else how := 'page'; src := 'directory'; detail := 'Storytelling page'; end if;
  end if;
  if biz is null or not app.biz_in_assoc(biz) or not app.biz_listed(biz) then return null; end if;
  select association_id, display_name into network, bname from businesses where id = biz;
  select user_id into owner_id from business_members where business_id = biz and role = 'owner' and status = 'active' order by user_id limit 1;
  if owner_id is null then return null; end if;
  if who is not null and exists (select 1 from business_members where business_id = biz and user_id = who and status = 'active') then return null; end if;
  -- One request at a time per business and email; the same request on the same Central day is recorded once.
  perform pg_advisory_xact_lock(hashtextextended(biz::text || ':' || e, 0));
  request_date := (now() at time zone 'America/Chicago')::date;
  fingerprint := encode(digest(jsonb_build_array(e, n, msg)::text, 'sha256'), 'hex');
  if exists (select 1 from page_inquiries where business_id = biz and page = pg and request_digest = fingerprint and request_day = request_date) then
    return jsonb_build_object('businessId', biz, 'created', false, 'businessName', bname);
  end if;
  select id into cid from crm_contacts where business_id = biz and email = e::citext and archived_at is null and merged_into is null order by created_at limit 1;
  if cid is null then
    insert into crm_contacts (business_id, first_name, email, source, source_detail, owner_user_id, created_by, tags, email_ok, sms_ok)
      values (biz, n, e, src, detail, owner_id, owner_id,
        case when who is null then array['page inquiry', 'unverified guest'] else array['page inquiry', 'signed-in member'] end, false, false) returning id into cid;
  end if;
  insert into page_inquiries (association_id, business_id, page, feature_id, via, crm_contact_id, from_user_id, guest_name, guest_email, message, consent_text, request_digest, request_day)
    values (network, biz, pg, fid, how, cid, who, n, e, msg, 'I agree that this business may contact me about this request. This is not consent to marketing messages.', fingerprint, request_date)
    returning id into rid;
  insert into crm_activities (business_id, contact_id, kind, body, owner_user_id)
    values (biz, cid, 'note', 'Question from your ' || lower(detail) || case when who is null then ' (name and email not checked)' else ' (signed in)' end
      || '. Contact requested about this question only. ' || msg, owner_id);
  insert into crm_tasks (business_id, contact_id, title, due_at, assigned_to, dedupe_key)
    values (biz, cid, left('Reply to question from ' || n || ' (' || detail || ')', 300), now() + interval '1 day', owner_id, 'page-inquiry:' || rid);
  return jsonb_build_object('businessId', biz, 'created', true, 'businessName', bname, 'detail', detail);
end $$;
insert into notification_event_defaults values ('page.inquiry', 'immediate', 'off', 'immediate', 'off') on conflict do nothing;
select app.grant_runtime();
