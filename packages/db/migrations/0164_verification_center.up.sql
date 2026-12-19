-- Ported from V30 0065. -- Credential and business verification share the existing canonical business, permissions and audit trail.
alter table credentials drop constraint credentials_kind_check;
alter table credentials add constraint credentials_kind_check check(kind in ('Business license','Contractor license','Professional license','General liability insurance','Workers compensation insurance','Bond','Certification','Company registration','Representative identity'));
alter table credentials drop constraint credentials_status_check;
alter table credentials add constraint credentials_status_check check(status in ('submitted','verified','rejected','expired','withdrawn','revoked'));
alter table credentials add column jurisdiction text check(length(jurisdiction) between 2 and 160);
alter table credentials add column scope text check(length(scope) between 2 and 500);
alter table credentials add column review_method text check(review_method in ('issuer_lookup','issuer_confirmation','document_review','identity_sighting'));
alter table credentials add column review_valid_until date;
alter table credentials add constraint credential_identity_private check(kind<>'Representative identity' or (not show_on_profile and number_enc is null and number_last4 is null and evidence_media_id is null and verify_url is null));
create index credentials_review_queue on credentials(association_id,status,created_at desc,id);
create index credentials_business_history on credentials(business_id,created_at desc,id);

create or replace function app.verification_day(a uuid) returns date language sql stable security definer set search_path=public,pg_temp as $$
 select (now() at time zone time_zone)::date from associations where id=a
$$;
create or replace function app.credential_valid_until(c credentials) returns date language sql stable security definer set search_path=public,pg_temp as $$
 select least(c.expires_on,coalesce(c.review_valid_until,(c.reviewed_at at time zone (select time_zone from associations where id=c.association_id))::date+365))
$$;
create or replace function app.credential_current(c credentials) returns boolean language sql stable as $$
 select c.status='verified' and c.reviewed_at is not null and coalesce(app.credential_valid_until(c)>=app.verification_day(c.association_id),false)
$$;
-- Only the projected, current public claims can leave the private credential table.
drop policy cr_r on credentials;
create policy cr_r on credentials for select using(association_id=app.cur_assoc() and
 (app.biz_manage(business_id) or app.has_perm('credentials.verify') or
 (kind in ('Representative identity','Company registration') and app.has_perm('business.verify'))));
drop policy cr_i on credentials;
create policy cr_i on credentials for insert with check(association_id=app.cur_assoc() and app.biz_manage(business_id) and created_by=app.uid() and status='submitted' and reviewed_by is null and reviewed_at is null and review_method is null and review_valid_until is null);
drop policy cr_u on credentials;
create policy cr_u on credentials for update using(association_id=app.cur_assoc() and (app.biz_manage(business_id) or app.has_perm('credentials.verify')))
 with check(association_id=app.cur_assoc() and (app.biz_manage(business_id) or app.has_perm('credentials.verify')));
create function app.credential_transition() returns trigger language plpgsql as $$
begin
 if (to_jsonb(new)-array['status','reviewed_by','reviewed_at','review_note','review_method','review_valid_until']) is distinct from
    (to_jsonb(old)-array['status','reviewed_by','reviewed_at','review_note','review_method','review_valid_until']) then
  raise exception 'credential submission is immutable' using errcode='23514';
 end if;
 if new.status='withdrawn' and old.status in ('submitted','verified','expired') and app.biz_manage(old.business_id)
    and new.reviewed_by is not distinct from old.reviewed_by and new.reviewed_at is not distinct from old.reviewed_at
    and new.review_note is not distinct from old.review_note and new.review_method is not distinct from old.review_method and new.review_valid_until is not distinct from old.review_valid_until then return new; end if;
 if app.has_perm('credentials.verify') and not app.in_biz(old.business_id) and old.created_by<>app.uid() and new.reviewed_by=app.uid() and
    ((old.status='submitted' and new.status in ('verified','rejected')) or (old.status='verified' and new.status='revoked')) then return new; end if;
 raise exception 'invalid credential transition' using errcode='42501';
end $$;
create trigger credential_transition before update on credentials for each row execute function app.credential_transition();

create function app.public_credential_badges(b uuid) returns table(id uuid,business_id uuid,kind text,issuer text,jurisdiction text,scope text,expires_on date,valid_until date,reviewed_at timestamptz)
 language sql stable security definer set search_path=public,pg_temp as $$
 select c.id,c.business_id,c.kind,c.issuer,c.jurisdiction,c.scope,c.expires_on,app.credential_valid_until(c),c.reviewed_at
 from credentials c where c.business_id=b and c.association_id=app.cur_assoc() and app.biz_listed(b) and c.show_on_profile and c.kind<>'Representative identity' and app.credential_current(c)
 order by c.kind,c.id limit 100
$$;
-- Ready, private evidence belonging to this credential is accessible only to the managing team or authorized staff.
create function app.credential_evidence_key(cid uuid) returns table(storage_key text) language sql stable security definer set search_path=public,pg_temp as $$
 select a.storage_key from credentials c join media_assets a on a.id=c.evidence_media_id and a.business_id=c.business_id
 where c.id=cid and c.association_id=app.cur_assoc() and a.visibility='private' and a.status='ready' and a.kind in ('document','image')
 and (app.biz_manage(c.business_id) or app.has_perm('credentials.verify'))
$$;
create function app.private_credential_media() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if (new.visibility<>'private' or new.business_id is distinct from old.business_id) and
    (new.visibility is distinct from old.visibility or new.business_id is distinct from old.business_id) and exists(select 1 from credentials where evidence_media_id=old.id) then
  raise exception 'credential evidence must remain private' using errcode='23514';
 end if;
 return new;
end $$;
create trigger private_credential_media before update on media_assets for each row execute function app.private_credential_media();

create table business_verification_requests(
 id uuid primary key default gen_random_uuid(),
 association_id uuid not null references associations(id),
 business_id uuid not null references businesses(id),
 applicant_id uuid not null references users(id),
 legal_name text not null,
 identity_credential_id uuid not null references credentials(id),
 registration_credential_id uuid not null references credentials(id),
 status text not null default 'submitted' check(status in ('submitted','verified','rejected','withdrawn')),
 submitted_at timestamptz not null default now(),
 reviewed_at timestamptz, reviewed_by uuid references users(id), review_note text,
 check(identity_credential_id<>registration_credential_id)
);
create unique index business_verification_one_open on business_verification_requests(business_id) where status='submitted';
create index business_verification_queue on business_verification_requests(association_id,status,submitted_at desc,id);
alter table business_verification_requests enable row level security;
create policy bvr_read on business_verification_requests for select using(association_id=app.cur_assoc() and (app.biz_manage(business_id) or app.has_perm('business.verify')));
create policy bvr_insert on business_verification_requests for insert with check(association_id=app.cur_assoc() and app.biz_role(business_id)='owner' and applicant_id=app.uid() and status='submitted' and reviewed_by is null and reviewed_at is null);
create policy bvr_update on business_verification_requests for update using(association_id=app.cur_assoc() and (app.biz_role(business_id)='owner' or app.has_perm('business.verify')))
 with check(association_id=app.cur_assoc() and (app.biz_role(business_id)='owner' or app.has_perm('business.verify')));
create function app.business_verification_transition() returns trigger language plpgsql as $$
begin
 if (to_jsonb(new)-array['status','reviewed_by','reviewed_at','review_note']) is distinct from (to_jsonb(old)-array['status','reviewed_by','reviewed_at','review_note']) or old.status<>'submitted' then
  raise exception 'business verification submission is immutable' using errcode='23514';
 end if;
 if new.status='withdrawn' and app.biz_role(old.business_id)='owner' and new.reviewed_by is null and new.reviewed_at is null and new.review_note is null then return new; end if;
 if new.status in ('verified','rejected') and app.has_perm('business.verify') and old.applicant_id<>app.uid() and not app.in_biz(old.business_id) and new.reviewed_by=app.uid() then return new; end if;
 raise exception 'invalid business verification transition' using errcode='42501';
end $$;
create trigger business_verification_transition before update on business_verification_requests for each row execute function app.business_verification_transition();

alter table businesses add column verification_expires_on date;
alter table businesses add column verification_basis_request_id uuid references business_verification_requests(id);
create function app.business_verification_state(b uuid) returns text language sql stable security definer set search_path=public,pg_temp as $$
 select case when x.verification_status='verified' and
  ((x.verification_expires_on is not null and x.verification_expires_on<app.verification_day(x.association_id))
    or (x.verification_basis_request_id is not null and not exists(
     select 1 from business_verification_requests r join credentials i on i.id=r.identity_credential_id join credentials c on c.id=r.registration_credential_id
     where r.id=x.verification_basis_request_id and r.business_id=x.id and r.association_id=x.association_id and r.status='verified' and r.legal_name=x.legal_name
      and i.business_id=x.id and c.business_id=x.id and i.association_id=x.association_id and c.association_id=x.association_id
      and i.kind='Representative identity' and c.kind='Company registration' and app.credential_current(i) and app.credential_current(c)))) then 'expired'
 else x.verification_status end
 from businesses x where x.id=b and x.association_id=app.cur_assoc()
$$;
create function app.business_verification_name_change() returns trigger language plpgsql as $$
begin
 if new.legal_name is distinct from old.legal_name then
  new.verification_status:='unverified';new.verified_at:=null;new.verified_by:=null;new.verification_expires_on:=null;new.verification_basis_request_id:=null;
 end if;
 return new;
end $$;
create trigger business_verification_name_change before update of legal_name on businesses for each row execute function app.business_verification_name_change();
select app.grant_runtime();
