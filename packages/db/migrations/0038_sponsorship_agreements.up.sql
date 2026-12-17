-- Sponsorship join steps (Steven, 16 December 2026: "i need the sponsership clear how to join join within the app. And in the sponsorship, they will have access
-- automatically to the documents for the 501c3 information that they will be provided once they have solidified a contract agreement. Then once it's approved,
-- then that information will be sent to them. Put that in the portal." Card answered Approve.)
-- Steps: the business applies for a tier; the office uploads the sponsorship agreement; the sponsor signs it in the portal; the office approves;
-- the 501(c)(3) documents the office uploaded are released to the sponsor in the portal with an in-app notice. THE NET writes no contract or tax text:
-- every document is a PDF the office supplies. Files are kept encrypted in the database (PDF only, up to 10 MB) and served only through the API.
alter table sponsor_applications drop constraint sponsor_applications_status_check;
alter table sponsor_applications add constraint sponsor_applications_status_check check (status in ('pending','agreement_sent','signed','approved','declined','ended'));
alter table sponsor_applications
  add column agreement_sent_at timestamptz,
  add column signed_at timestamptz,
  add column signed_by uuid references users(id),
  add column signed_name text check (signed_name is null or length(signed_name) between 2 and 120),
  add column signed_title text check (signed_title is null or length(signed_title) between 2 and 120),
  add column signed_ip inet,
  add column signed_agreement_sha256 text check (signed_agreement_sha256 is null or signed_agreement_sha256 ~ '^[0-9a-f]{64}$'),
  add column docs_released_at timestamptz;

create table sponsor_documents (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  kind text not null check (kind in ('agreement','nonprofit')),
  application_id uuid references sponsor_applications(id) on delete cascade,
  title text not null check (length(title) between 2 and 160),
  file_name text not null check (length(file_name) between 1 and 200),
  content_type text not null check (content_type = 'application/pdf'),
  bytes int not null check (bytes between 1 and 10000000),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  content_enc text not null,
  uploaded_by uuid not null references users(id),
  created_at timestamptz not null default now(),
  retired_at timestamptz,
  check ((kind = 'agreement') = (application_id is not null))
);
create index sponsor_documents_app on sponsor_documents(application_id, created_at desc) where kind = 'agreement';
create index sponsor_documents_np on sponsor_documents(association_id, created_at desc) where kind = 'nonprofit';

-- The sponsor's business sees its own agreement once the office sends it, and the 501(c)(3) documents only after it signed and the office approved.
create or replace function app.sponsor_doc_visible(d sponsor_documents) returns boolean language sql stable security definer set search_path = public as $$
  select app.has_perm('sponsors.manage') or (d.retired_at is null and case d.kind
    when 'agreement' then exists (select 1 from sponsor_applications a where a.id = d.application_id and app.in_biz(a.business_id)
      and a.status in ('agreement_sent','signed','approved','ended') and d.id = (select x.id from sponsor_documents x where x.application_id = a.id and x.retired_at is null order by x.created_at desc limit 1))
    when 'nonprofit' then exists (select 1 from sponsor_applications a where a.association_id = d.association_id and app.in_biz(a.business_id)
      and a.status = 'approved' and a.signed_at is not null and a.docs_released_at is not null and (a.ends_on is null or a.ends_on >= current_date))
    else false end) $$;

insert into notification_event_defaults(event_key, in_app, push, email, sms) values
  ('sponsor.agreement', 'immediate', 'off', 'off', 'off'),
  ('sponsor.signed', 'immediate', 'off', 'off', 'off'),
  ('sponsor.documents', 'immediate', 'off', 'off', 'off')
on conflict (event_key) do nothing;

alter table sponsor_documents enable row level security;
create policy assoc_scope on sponsor_documents as restrictive for all using (app.cur_assoc() is null or association_id = app.cur_assoc()) with check (association_id = app.cur_assoc());
create policy sd_r on sponsor_documents for select using (app.sponsor_doc_visible(sponsor_documents));
create policy sd_i on sponsor_documents for insert with check (app.has_perm('sponsors.manage') and uploaded_by = app.uid());
create policy sd_u on sponsor_documents for update using (app.has_perm('sponsors.manage'));
-- The sponsor's owner or manager records the signature on its own application; everything else on the application stays with the office.
create policy sa_sign on sponsor_applications for update using (app.biz_manage(business_id) and status = 'agreement_sent') with check (app.biz_manage(business_id) and status = 'signed');
-- The office members who hold sponsors.manage in this association, so a sponsor's signature can notify them without reading admin assignments.
create or replace function app.sponsor_office() returns setof uuid language sql stable security definer set search_path = public as $$
  select distinct a.user_id from admin_role_assignments a join admin_roles r on r.id = a.role_id
  where a.revoked_at is null and (a.association_id is null or a.association_id = app.cur_assoc())
    and ('sponsors.manage' = any(r.permissions) or '*' = any(r.permissions)) and app.uid() is not null
$$;
select app.grant_runtime();
