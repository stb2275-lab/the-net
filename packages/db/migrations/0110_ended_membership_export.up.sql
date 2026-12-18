-- RR-131 (S25-0581; matching member app R-133): after a membership ends, the business's owner or manager can still download a copy of
-- their own records right away, without a staff step. A membership has ended when it is suspended, canceled or expired, or when the
-- business has no membership and its latest application was not approved. Active, past due, grace, approved-unpaid and pending
-- applicants see no change. The copy reads only; nothing is changed or deleted. CRM document file contents and other people's sealed
-- messages are left out (documents are listed by name, size and fingerprint).
create or replace function app.ended_membership_state(b uuid) returns text language sql stable security definer set search_path = public as $$
  select case
    when ms.status in ('suspended','canceled','expired') then ms.status
    when ms.status is null and la.status = 'rejected' then 'not_approved'
  end
  from (select 1) one
  left join lateral (select status from memberships where business_id = b order by updated_at desc limit 1) ms on true
  left join lateral (select status from membership_applications where business_id = b order by submitted_at desc limit 1) la on true $$;

create or replace function app.ended_export_businesses() returns table (business_id uuid, name text, role text, state text)
language sql stable security definer set search_path = public as $$
  select m.business_id, b.display_name, m.role, app.ended_membership_state(m.business_id)
  from business_members m join businesses b on b.id = m.business_id
  where m.user_id = app.uid() and m.status = 'active' and m.role in ('owner','manager')
    and b.association_id = app.cur_assoc() and app.ended_membership_state(m.business_id) is not null
  order by b.display_name $$;

create or replace function app.ended_membership_export(b uuid) returns jsonb language plpgsql stable security definer set search_path = public as $f$
declare st text;
begin
  select e.state into st from app.ended_export_businesses() e where e.business_id = b;
  if st is null then raise exception 'export_not_available' using errcode = '42501'; end if;
  return jsonb_build_object(
    'scope', 'your profile, the business record and member page, membership and application, and the business CRM records (contacts, companies, deals, tasks, activity, appointments, support tickets and notes, document list, segments, campaigns). Document file contents and other people''s sealed messages are not included.',
    'generatedAt', now(), 'membershipState', st,
    'profile', (select to_jsonb(x) from (select id, email, display_name, headline, locale, time_zone, created_at from users where id = app.uid()) x),
    'business', (select to_jsonb(x) from (select id, slug, legal_name, display_name, summary, services_text, offers_to_members, seeks_from_members, website, city, region, country,
      postal_code, service_area, service_scope, business_size, target_customers, partnership_preferences, referral_preferences, availability, availability_status, qualifications,
      social_links, verification_status, status, created_at, updated_at from businesses where id = b) x),
    'memberPage', (select to_jsonb(x) from (select status, default_locale, tagline, theme, buttons, booking_url, published_at, updated_at from business_pages where business_id = b) x),
    'listings', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at), '[]'::jsonb) from (select id, kind, name, category, description, pricing_mode, price_cents, price_min_cents,
      price_max_cents, member_price_cents, currency, availability, service_area, external_url, terms, status, visibility, published_at, created_at from listings where business_id = b) x),
    'memberships', (select coalesce(jsonb_agg(to_jsonb(x) order by x.updated_at), '[]'::jsonb) from (select status, started_at, paid_through, current_period_end, grace_until, canceled_at,
      suspended_reason, complimentary, comp_until, updated_at from memberships where business_id = b) x),
    'applications', (select coalesce(jsonb_agg(to_jsonb(x) order by x.submitted_at), '[]'::jsonb) from (select status, submitted_at, reviewed_at, decision_note, answers from membership_applications where business_id = b) x),
    'crm', jsonb_build_object(
      'contacts', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at), '[]'::jsonb) from (select id, company_id, first_name, last_name, email, phone, title, source, source_detail, tags,
        custom, email_ok, sms_ok, do_not_contact, birth_date, time_zone, merged_into, archived_at, created_at, updated_at from crm_contacts where business_id = b) x),
      'companies', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at), '[]'::jsonb) from (select id, name, domain, phone, website, address, street, city, county, state, zip, naics,
        tags, custom, do_not_contact, archived_at, created_at, updated_at from crm_companies where business_id = b) x),
      'deals', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at), '[]'::jsonb) from (select id, name, contact_id, company_id, stage_key, value_cents, currency, probability,
        expected_close, status, loss_reason, source, won_at, lost_at, created_at, updated_at from crm_opportunities where business_id = b) x),
      'tasks', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at), '[]'::jsonb) from (select id, contact_id, opportunity_id, title, due_at, status, completed_at, created_at from crm_tasks where business_id = b) x),
      'activity', (select coalesce(jsonb_agg(to_jsonb(x) order by x.occurred_at), '[]'::jsonb) from (select id, contact_id, company_id, opportunity_id, kind, body, occurred_at from crm_activities where business_id = b) x),
      'appointments', (select coalesce(jsonb_agg(to_jsonb(x) order by x.starts_at), '[]'::jsonb) from (select id, contact_id, title, starts_at, duration_min, mode, location, video_url, notes, status, created_at from crm_appointments where business_id = b) x),
      'tickets', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at), '[]'::jsonb) from (select t.id, t.contact_id, t.subject, t.description, t.priority, t.channel, t.status, t.resolved_at, t.created_at,
        (select coalesce(jsonb_agg(jsonb_build_object('body', n.body, 'createdAt', n.created_at) order by n.created_at), '[]'::jsonb) from crm_ticket_notes n where n.ticket_id = t.id) notes
        from crm_tickets t where t.business_id = b) x),
      'documents', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at), '[]'::jsonb) from (select id, contact_id, opportunity_id, title, filename, content_type, size_bytes, sha256, created_at from crm_documents where business_id = b) x),
      'segments', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at), '[]'::jsonb) from (select id, name, filter, created_at from crm_segments where business_id = b) x),
      'campaigns', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at), '[]'::jsonb) from (select id, name, channel, campaign_type, destination_url, utm_source, utm_medium, utm_campaign,
        starts_on, ends_on, status, created_at from crm_campaigns where business_id = b) x)));
end $f$;

select app.grant_runtime();
