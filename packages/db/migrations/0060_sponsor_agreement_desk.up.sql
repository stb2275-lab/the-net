-- Sponsorship agreement desk (ported from the V8 engineering source 0049): an approved sponsor gets a fixed offer with term, amount, placement,
-- exclusivity, terms and deliverables; the business owner accepts or declines; staff record the outside payment receipt, activate, end, and mark
-- deliverables done with evidence. The existing application, signing and 501(c)(3) document steps are unchanged. No payment is taken here.
create unique index if not exists sponsor_app_assoc_id on sponsor_applications(association_id, id);
create table sponsor_agreements (
 id uuid primary key default gen_random_uuid(),
 association_id uuid not null default app.cur_assoc() references associations(id),
 application_id uuid not null,
 business_id uuid not null references businesses(id),
 tier_name text not null,
 tier_key text not null,
 starts_on date not null,
 ends_on date not null check (ends_on>=starts_on),
 amount_cents bigint not null check(amount_cents between 0 and 100000000000),
 currency text not null default 'USD' check(currency='USD'),
 slot text not null check(slot in ('network','home','feed','events','directory_footer','newsletter')),
 exclusive boolean not null default false,
 terms text not null check(length(terms) between 10 and 10000),
 deliverables text[] not null check(cardinality(deliverables) between 1 and 20),
 status text not null default 'offered' check(status in ('offered','accepted','active','declined','canceled','ended')),
 created_by uuid not null references users(id),
 created_at timestamptz not null default now(),
 accepted_by uuid references users(id),
 accepted_at timestamptz,
 paid_reference text,
 paid_at timestamptz,
 paid_by uuid references users(id),
 activated_at timestamptz,
 ended_at timestamptz,
 end_reason text,
 foreign key(association_id, application_id) references sponsor_applications(association_id,id),
 check((accepted_by is null)=(accepted_at is null)),
 check((paid_reference is null)=(paid_at is null) and (paid_by is null)=(paid_at is null)),
 check(status not in ('accepted','active','ended') or accepted_at is not null),
 check(status <> 'active' or (activated_at is not null and (amount_cents=0 or paid_at is not null)))
);
create unique index sponsor_agreement_receipt_unique on sponsor_agreements(association_id,lower(paid_reference)) where paid_reference is not null;
create index sponsor_agreements_by_app on sponsor_agreements(association_id,application_id,created_at desc);
create index sponsor_agreements_placement on sponsor_agreements(association_id,slot,starts_on,ends_on) where status='active';
create table sponsor_deliverables (
 id uuid primary key default gen_random_uuid(),
 agreement_id uuid not null references sponsor_agreements(id),
 label text not null check(length(label) between 1 and 200),
 ordinal integer not null check(ordinal>=0),
 completed_by uuid references users(id),
 completed_at timestamptz,
 evidence text check(length(evidence)<=2000),
 unique(agreement_id,ordinal),
 check((completed_by is null)=(completed_at is null)),
 check(completed_at is null or length(evidence)>0)
);
alter table sponsor_agreements enable row level security;
alter table sponsor_deliverables enable row level security;
create trigger sponsor_agreement_assoc before insert on sponsor_agreements for each row execute function app.inherit_assoc();
create trigger sponsor_agreement_assoc_frozen before update on sponsor_agreements for each row execute function app.freeze_assoc();
create policy sg_scope on sponsor_agreements as restrictive for all using (association_id=app.cur_assoc()) with check(association_id=app.cur_assoc());
create policy sg_read on sponsor_agreements for select using(app.in_biz(business_id) or app.has_perm('sponsors.manage'));
create policy sg_insert on sponsor_agreements for insert with check(app.has_perm('sponsors.manage') and created_by=app.uid() and status='offered' and exists(select 1 from sponsor_applications a where a.id=application_id and a.association_id=sponsor_agreements.association_id and a.business_id=sponsor_agreements.business_id and a.status='approved'));
create policy sg_admin_update on sponsor_agreements for update using(app.has_perm('sponsors.manage')) with check(app.has_perm('sponsors.manage'));
create policy sg_owner_update on sponsor_agreements for update using(app.biz_role(business_id)='owner' and status='offered') with check(app.biz_role(business_id)='owner' and status in ('accepted','declined'));
create policy sd_read on sponsor_deliverables for select using(exists(select 1 from sponsor_agreements a where a.id=agreement_id));
create policy sd_insert on sponsor_deliverables for insert with check(app.has_perm('sponsors.manage') and exists(select 1 from sponsor_agreements a where a.id=agreement_id));
create policy sd_update on sponsor_deliverables for update using(app.has_perm('sponsors.manage') and exists(select 1 from sponsor_agreements a where a.id=agreement_id)) with check(app.has_perm('sponsors.manage') and exists(select 1 from sponsor_agreements a where a.id=agreement_id));

-- The offer is an immutable commercial snapshot. Neither staff nor the applicant can change it.
create function app.guard_sponsor_agreement() returns trigger language plpgsql as $$
begin
 if (to_jsonb(new)-array['status','accepted_by','accepted_at','paid_reference','paid_at','paid_by','activated_at','ended_at','end_reason']) is distinct from
    (to_jsonb(old)-array['status','accepted_by','accepted_at','paid_reference','paid_at','paid_by','activated_at','ended_at','end_reason']) then
  raise exception 'Sponsorship terms cannot be changed';
 end if;
 if old.accepted_at is not null and (new.accepted_at,new.accepted_by) is distinct from (old.accepted_at,old.accepted_by) then raise exception 'Acceptance is immutable'; end if;
 if old.paid_at is not null and (new.paid_at,new.paid_by,new.paid_reference) is distinct from (old.paid_at,old.paid_by,old.paid_reference) then raise exception 'Receipt is immutable'; end if;
 if new.status<>old.status and not ((old.status='offered' and new.status in ('accepted','declined','canceled')) or (old.status='accepted' and new.status in ('active','canceled')) or (old.status='active' and new.status='ended')) then raise exception 'Invalid sponsorship transition'; end if;
 if app.uid() is not null and not app.has_perm('sponsors.manage') then
  if old.status<>'offered' or new.status not in ('accepted','declined') or new.paid_at is not null or new.activated_at is not null or new.ended_at is not null or new.end_reason is not null or
     (new.status='accepted' and (new.accepted_by is distinct from app.uid() or new.accepted_at is null)) or
     (new.status='declined' and new.accepted_at is not null) then raise exception 'Invalid applicant action'; end if;
 end if;
 return new;
end $$;
create trigger sponsor_terms_immutable before update on sponsor_agreements for each row execute function app.guard_sponsor_agreement();
insert into notification_event_defaults values ('sponsor.offer','immediate','off','off','off'),('sponsor.active','immediate','off','off','off'),('sponsor.canceled','immediate','off','off','off'),('sponsor.ended','immediate','off','off','off') on conflict do nothing;
-- Public sponsor list: an application with agreements shows only while one is active today; its placements are the active slots.
create function app.sponsor_live(app_id uuid) returns text[] language sql stable security definer set search_path = public as $f$
 select case when not exists(select 1 from sponsor_agreements g where g.application_id=app_id) then array[]::text[]
  else (select array_agg(distinct g.slot order by g.slot) from sponsor_agreements g where g.application_id=app_id and g.status='active'
   and g.starts_on<=(now() at time zone 'America/Chicago')::date and g.ends_on>=(now() at time zone 'America/Chicago')::date) end
$f$;
-- Application rows (with their private messages and notes) are no longer readable by everyone once approved.
-- Public views read through definers: app.sponsor_live (above) is called on rows the caller can already see, so the list uses app.current_sponsor_rows().
drop policy sa_r on sponsor_applications;
create policy sa_r on sponsor_applications for select using (app.in_biz(business_id) or app.has_perm('sponsors.manage') or app.has_perm('finance.read'));
create function app.current_sponsor_rows() returns table(application_id uuid, business_id uuid, display_name text, slug text, tier text, tier_key text, rank int, slots text[])
 language sql stable security definer set search_path = public as $f$
 select * from (select a.id, b.id, b.display_name, b.slug, st.name, st.key, st.rank, app.sponsor_live(a.id) slots
  from sponsor_applications a join businesses b on b.id = a.business_id join sponsor_tiers st on st.id = a.tier_id
  where a.association_id = app.cur_assoc() and a.status = 'approved' and (a.starts_on is null or a.starts_on <= current_date) and (a.ends_on is null or a.ends_on >= current_date)) x
 where x.slots is not null
$f$;
select app.grant_runtime();
