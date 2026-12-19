-- RR-204: a business asks one of its CRM contacts for a testimonial with a one-time link. The person writes it on THE NET
-- and agrees to publication there; it goes into testimonials as pending and THE NET office reviews it as before.
create table testimonial_requests (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  contact_id uuid not null references crm_contacts(id) on delete cascade,
  token_hash text not null unique check (length(token_hash) = 64),
  created_by uuid references users(id) on delete set null,
  via text not null default 'person' check (via in ('person','workflow')),
  expires_at timestamptz not null,
  used_at timestamptz,
  testimonial_id uuid references testimonials(id) on delete set null,
  created_at timestamptz not null default now()
);
create index testimonial_requests_contact on testimonial_requests(contact_id, created_at desc);
alter table testimonials add column request_id uuid references testimonial_requests(id) on delete set null;
alter table testimonial_requests enable row level security;
create policy tr_read on testimonial_requests for select using (app.biz_in_assoc(business_id) and app.biz_role(business_id) in ('owner','manager','sales_rep'));
create policy tr_insert on testimonial_requests for insert with check (app.biz_in_assoc(business_id) and app.biz_role(business_id) in ('owner','manager','sales_rep') and created_by = app.uid() and via = 'person' and used_at is null);
-- Submission happens through the API as the system role; there is no runtime update policy.
select app.grant_runtime();
