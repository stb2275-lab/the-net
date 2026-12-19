-- V30 0060 launch requests, ported. app.launch_member already exists (0160).
-- Private celebration requests feed the existing event ledger, never a parallel RSVP system.
alter table events drop constraint events_kind_check;
alter table events add constraint events_kind_check check(kind in ('networking','grand_opening','ribbon_cutting','anniversary','product_launch','seminar','workshop','webinar','training','conference','trade_show','community','member_appreciation','virtual_meeting','industry'));
create table launch_requests (
 id uuid primary key default gen_random_uuid(),
 association_id uuid not null default app.cur_assoc() references associations(id) on delete restrict,
 business_id uuid not null references businesses(id) on delete cascade,
 requested_by uuid references users(id) on delete set null,
 client_key uuid not null,
 kind text not null check(kind in ('grand_opening','ribbon_cutting','anniversary')),
 package_key text not null check(package_key in ('ceremony','showcase','network_launch')),
 title text not null check(length(title) between 3 and 160),
 address text not null check(length(address) between 3 and 400),
 details text not null default '' check(length(details)<=3000),
 preferred_start timestamptz not null, preferred_end timestamptz not null,
 status text not null default 'submitted' check(status in ('submitted','scheduled','declined','canceled','completed')),
 scheduled_start timestamptz, scheduled_end timestamptz,
 coordinator_id uuid references users(id) on delete set null,
 ambassador_id uuid references users(id) on delete set null,
 ambassador_response text check(ambassador_response in ('pending','accepted','declined')),
 decision_note text not null default '' check(length(decision_note)<=1000),
 event_id uuid unique references events(id) on delete set null,
 revision int not null default 0,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(business_id,client_key),
 check(preferred_end>preferred_start),
 check((scheduled_start is null and scheduled_end is null) or (scheduled_start is not null and scheduled_end is not null and scheduled_end>scheduled_start)),
 check(status not in ('scheduled','completed') or scheduled_start is not null)
);
create index launch_calendar_idx on launch_requests(association_id,scheduled_start,scheduled_end) where status='scheduled';
create index launch_ambassador_idx on launch_requests(association_id,ambassador_id,status);
create trigger launch_freeze_assoc before update on launch_requests for each row execute function app.freeze_assoc();
create trigger launch_touch before update on launch_requests for each row execute function app.touch();
create function app.launch_eligible(u uuid) returns boolean language sql stable security definer set search_path=public,pg_temp as $$
 select exists(select 1 from business_members bm join businesses b on b.id=bm.business_id
 join memberships m on m.business_id=b.id join users p on p.id=bm.user_id
 where bm.user_id=u and bm.status='active' and b.association_id=app.cur_assoc()
 and b.status='active' and m.status in ('active','past_due','grace') and p.status='active' and p.deleted_at is null)
$$;
-- Candidate lookup returns only association-scoped active member names, not contact information.
create function app.launch_candidates(q text) returns table(id uuid,name text) language sql stable security definer set search_path=public,pg_temp as $$
 select p.id,p.display_name from public_people p where app.has_perm('events.manage') and app.launch_eligible(p.id)
 and ($1='' or strpos(lower(p.display_name),lower($1))>0) order by p.display_name,p.id limit 100
$$;
alter table launch_requests enable row level security;
create policy launch_read on launch_requests for select using(association_id=app.cur_assoc() and
 (app.has_perm('events.manage') or app.launch_member(business_id) or (ambassador_id=app.uid() and app.launch_eligible(app.uid()) and status in ('scheduled','completed'))));
create policy launch_insert on launch_requests for insert with check(association_id=app.cur_assoc() and app.launch_member(business_id)
 and requested_by=app.uid() and status='submitted' and event_id is null and ambassador_id is null and coordinator_id is null and scheduled_start is null);
create policy launch_update on launch_requests for update using(association_id=app.cur_assoc() and
 (app.has_perm('events.manage') or app.launch_member(business_id) or (ambassador_id=app.uid() and app.launch_eligible(app.uid()) and status='scheduled')))
 with check(association_id=app.cur_assoc() and (app.has_perm('events.manage') or app.launch_member(business_id) or (ambassador_id=app.uid() and app.launch_eligible(app.uid()) and status='scheduled')));
revoke all on function app.launch_eligible(uuid),app.launch_candidates(text) from public;
insert into notification_event_defaults(event_key,in_app,push,email,sms) values('event.launch','immediate','off','off','off') on conflict do nothing;
select app.grant_runtime();
