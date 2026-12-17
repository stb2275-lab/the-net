-- RR-91 (S25-0415): a question sent from a sponsor's profile page becomes a lead in the sponsor's CRM (source sponsor). When the visitor came
-- from one of the sponsor's own sponsored placements (ad_placements), the lead names that campaign. Contact is about this request only.
alter table page_inquiries drop constraint page_inquiries_page_check;
alter table page_inquiries add constraint page_inquiries_page_check check (page in ('profile', 'spotlight', 'sponsor'));
alter table page_inquiries add column ad_id uuid references ad_placements(id) on delete set null;

create function app.capture_sponsor_inquiry(biz uuid, ad uuid, n text, e text, msg text, consent boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare network uuid; bname text; owner_id uuid; cid uuid; rid uuid; fingerprint text; request_date date; detail text := 'Sponsor page'; tag text := 'sponsor page'; head text; who uuid := app.uid();
begin
  n := trim(n); e := lower(trim(e)); msg := trim(msg);
  if consent is distinct from true or n is null or length(n) not between 1 and 120 or e is null or length(e) > 254
    or e !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' or msg is null or length(msg) not between 5 and 2000 then return null; end if;
  if app.control('publishing.public_paused') then return null; end if;
  -- Only a current sponsor has a sponsor page.
  if biz is null or not exists (select 1 from app.current_sponsor_rows() s where s.business_id = biz) then return null; end if;
  if ad is not null then
    select a.headline into head from ad_placements a where a.id = ad and a.business_id = biz and a.status = 'approved';
    if head is null then ad := null; else detail := left('Sponsor campaign: ' || head, 200); tag := 'sponsor campaign'; end if;
  end if;
  select association_id, display_name into network, bname from businesses where id = biz;
  select user_id into owner_id from business_members where business_id = biz and role = 'owner' and status = 'active' order by user_id limit 1;
  if owner_id is null then return null; end if;
  if who is not null and exists (select 1 from business_members where business_id = biz and user_id = who and status = 'active') then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended(biz::text || ':' || e, 0));
  request_date := (now() at time zone 'America/Chicago')::date;
  fingerprint := encode(digest(jsonb_build_array(e, n, msg)::text, 'sha256'), 'hex');
  if exists (select 1 from page_inquiries where business_id = biz and page = 'sponsor' and request_digest = fingerprint and request_day = request_date) then
    return jsonb_build_object('businessId', biz, 'created', false, 'businessName', bname, 'detail', detail);
  end if;
  select id into cid from crm_contacts where business_id = biz and email = e::citext and archived_at is null and merged_into is null order by created_at limit 1;
  if cid is null then
    insert into crm_contacts (business_id, first_name, email, source, source_detail, owner_user_id, created_by, tags, email_ok, sms_ok)
      values (biz, n, e, 'sponsor', detail, owner_id, owner_id,
        array[tag, case when who is null then 'unverified guest' else 'signed-in member' end], false, false) returning id into cid;
  end if;
  insert into page_inquiries (association_id, business_id, page, ad_id, via, crm_contact_id, from_user_id, guest_name, guest_email, message, consent_text, request_digest, request_day)
    values (network, biz, 'sponsor', ad, 'page', cid, who, n, e, msg, 'I agree that this business may contact me about this request. This is not consent to marketing messages.', fingerprint, request_date)
    returning id into rid;
  insert into crm_activities (business_id, contact_id, kind, body, owner_user_id)
    values (biz, cid, 'note', 'Question from your ' || case when ad is null then 'sponsor page' else 'sponsor campaign "' || head || '"' end
      || case when who is null then ' (name and email not checked)' else ' (signed in)' end || '. Contact requested about this question only. ' || msg, owner_id);
  insert into crm_tasks (business_id, contact_id, title, due_at, assigned_to, dedupe_key)
    values (biz, cid, left('Reply to question from ' || n || ' (' || detail || ')', 300), now() + interval '1 day', owner_id, 'page-inquiry:' || rid);
  return jsonb_build_object('businessId', biz, 'created', true, 'businessName', bname, 'detail', detail);
end $$;
select app.grant_runtime();
