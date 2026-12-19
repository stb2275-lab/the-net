-- Ported from V30 0068. -- The association's private membership office CRM is a projection of the existing membership,
-- application, sponsorship and billing records, not a duplicate of the member's business CRM.
create function app.office_crm_records(target uuid default null)
returns table(business_id uuid,display_name text,city text,region text,application_id uuid,
 application_status text,submitted_at timestamptz,reviewed_at timestamptz,membership_status text,
 directory_listed boolean,paid_through text,renewal_date text,renewal_state text,
 sponsor_status text,agreement_status text,sponsor_end text,stage text)
language sql stable security definer set search_path=public,pg_temp as $$
 select b.id,b.display_name,b.city,b.region,a.id,a.status,a.submitted_at,a.reviewed_at,m.status,
 app.biz_listed(b.id),
 case when f.finance then to_char(m.paid_through,'YYYY-MM-DD') end,
 case when f.finance then to_char(r.due,'YYYY-MM-DD') end,
 case when not f.finance then null
      when m.id is null then 'not_enrolled'
      when m.status in ('canceled','expired','suspended') then m.status
      when m.complimentary then 'complimentary'
      when m.cancel_at_period_end then 'cancel_pending'
      when m.status='approved_unpaid' then 'unpaid'
      when r.due is null then 'not_scheduled'
      when r.due<r.today then 'overdue'
      when r.due<=r.today+30 then 'due_soon' else 'current' end,
 sa.status,sg.status,to_char(coalesce(sg.ends_on,sa.ends_on),'YYYY-MM-DD'),
 coalesce(m.status,a.status,'sponsor_only')
 from businesses b
 join associations assoc on assoc.id=b.association_id
 cross join lateral (select app.has_perm('subscriptions.manage') or app.has_perm('finance.read') finance,
 app.has_perm('sponsors.manage') sponsors) f
 left join lateral (select x.id,x.status,x.submitted_at,x.reviewed_at from membership_applications x
   where x.association_id=b.association_id and x.business_id=b.id order by x.submitted_at desc,x.id desc limit 1) a on true
 left join memberships m on m.association_id=b.association_id and m.business_id=b.id
 left join lateral (select x.status,x.ends_on from sponsor_applications x where f.sponsors
   and x.association_id=b.association_id and x.business_id=b.id order by (x.status='approved') desc,x.created_at desc,x.id desc limit 1) sa on true
 left join lateral (select x.status,x.ends_on from sponsor_agreements x where f.sponsors
   and x.association_id=b.association_id and x.business_id=b.id order by (x.status='active') desc,x.created_at desc,x.id desc limit 1) sg on true
 cross join lateral (select coalesce(m.paid_through,(m.current_period_end at time zone assoc.time_zone)::date) due,
   (now() at time zone assoc.time_zone)::date today) r
 where app.cur_assoc() is not null and app.has_perm('members.approve') and b.association_id=app.cur_assoc()
 and (target is null or b.id=target) and (a.id is not null or m.id is not null or sa.status is not null or sg.status is not null)
$$;
create function app.office_crm_subject(b uuid) returns boolean
language sql stable security definer set search_path=public,pg_temp as $$
 select exists(select 1 from app.office_crm_records(b))
$$;
-- Staff-only records. Free text encrypted by the application; immutable notes and revision-checked tasks.
create table office_crm_notes(
 id uuid primary key default gen_random_uuid(),
 association_id uuid not null default app.cur_assoc() references associations(id),
 business_id uuid not null references businesses(id) on delete cascade,
 created_by uuid not null references users(id),
 request_key uuid not null,
 body_enc text not null check(length(body_enc) between 1 and 30000),
 created_at timestamptz not null default now(),
 unique(association_id,business_id,created_by,request_key)
);
create table office_crm_tasks(
 id uuid primary key default gen_random_uuid(),
 association_id uuid not null default app.cur_assoc() references associations(id),
 business_id uuid not null references businesses(id) on delete cascade,
 created_by uuid not null references users(id),
 request_key uuid not null,
 title_enc text not null check(length(title_enc) between 1 and 3000),
 due_on date not null,
 status text not null default 'open' check(status in ('open','done','cancelled')),
 revision integer not null default 0 check(revision>=0),
 resolved_at timestamptz,
 resolved_by uuid references users(id),
 created_at timestamptz not null default now(),
 unique(association_id,business_id,created_by,request_key),
 check((status='open' and resolved_at is null and resolved_by is null) or
       (status<>'open' and resolved_at is not null and resolved_by is not null))
);
create index office_crm_notes_subject on office_crm_notes(association_id,business_id,created_at desc);
create index office_crm_tasks_subject on office_crm_tasks(association_id,business_id,status,due_on);
alter table office_crm_notes enable row level security;
alter table office_crm_tasks enable row level security;
create policy office_crm_notes_read on office_crm_notes for select using (association_id=app.cur_assoc() and app.office_crm_subject(business_id));
create policy office_crm_notes_create on office_crm_notes for insert with check (association_id=app.cur_assoc() and created_by=app.uid() and app.office_crm_subject(business_id));
create policy office_crm_tasks_read on office_crm_tasks for select using (association_id=app.cur_assoc() and app.office_crm_subject(business_id));
create policy office_crm_tasks_create on office_crm_tasks for insert with check (association_id=app.cur_assoc() and created_by=app.uid() and app.office_crm_subject(business_id));
create policy office_crm_tasks_update on office_crm_tasks for update using (association_id=app.cur_assoc() and app.office_crm_subject(business_id))
 with check (association_id=app.cur_assoc() and app.office_crm_subject(business_id));
create function app.office_crm_task_identity() returns trigger language plpgsql set search_path=public,pg_temp as $$
begin
 if (new.id,new.association_id,new.business_id,new.created_by,new.request_key,new.title_enc,new.due_on,new.created_at)
 is distinct from (old.id,old.association_id,old.business_id,old.created_by,old.request_key,old.title_enc,old.due_on,old.created_at)
 then raise exception 'office_crm_task_identity_immutable' using errcode='42501'; end if;
 if new.revision<>old.revision+1 or new.status=old.status then
 raise exception 'office_crm_task_revision_required' using errcode='23514'; end if;
 return new;
end $$;
create trigger office_crm_task_identity before update on office_crm_tasks for each row execute function app.office_crm_task_identity();
select app.grant_runtime();
