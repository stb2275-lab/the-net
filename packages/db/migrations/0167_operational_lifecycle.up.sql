-- Durable records for internal scheduled work. No external send, charge or data deletion is performed by this schema.
create table scheduled_action_receipts (
  action_key text primary key,
  kind text not null,
  association_id uuid references associations(id),
  subject_id uuid not null,
  processed_at timestamptz not null default now()
);
alter table scheduled_action_receipts enable row level security;
create policy scheduled_action_staff_read on scheduled_action_receipts for select using (association_id=app.cur_assoc() and app.has_perm('security.manage'));
create index scheduled_action_association on scheduled_action_receipts(association_id,kind,processed_at desc);

create table notification_digest_items (
  notification_id uuid not null references notifications(id) on delete cascade,
  channel text not null check(channel in ('email','sms','push')),
  mode text not null check(mode in ('daily','weekly')),
  period_key date not null,
  queued_at timestamptz not null default now(),
  primary key(notification_id,channel)
);
alter table notification_digest_items enable row level security;
create policy notification_digest_self_read on notification_digest_items for select using(exists(select 1 from notifications n where n.id=notification_id and n.user_id=app.uid()));

-- Evaluations never modify the real send status and never claim provider delivery.
create table outbound_readiness (
  message_id uuid primary key references outbound_messages(id) on delete cascade,
  disposition text not null check(disposition in ('ready_for_provider','blocked','deferred')),
  reason text not null check(length(reason) between 1 and 100),
  checked_at timestamptz not null,
  next_check_at timestamptz not null
);
alter table outbound_readiness enable row level security;
-- Only aggregate counts are exposed by the narrow function below. It never reveals message bodies,
-- addresses, recipient identities or other businesses' data.
create function app.crm_outbound_readiness(b uuid) returns table(disposition text,reason text,total bigint)
language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
 if not coalesce(app.biz_manage(b),false) or not coalesce(app.biz_in_assoc(b),false) then raise exception 'permission_denied' using errcode='42501'; end if;
 return query select case when r.checked_at>now()-interval '10 minutes' then r.disposition else 'not_checked' end,case when r.checked_at>now()-interval '10 minutes' then r.reason else 'awaiting_worker' end,count(*)
 from outbound_messages m left join outbound_readiness r on r.message_id=m.id
 where m.business_id=b and m.status in ('queued','held','suppressed')
 group by case when r.checked_at>now()-interval '10 minutes' then r.disposition else 'not_checked' end,case when r.checked_at>now()-interval '10 minutes' then r.reason else 'awaiting_worker' end;
end $$;
revoke all on function app.crm_outbound_readiness(uuid) from public;
grant execute on function app.crm_outbound_readiness(uuid) to thenet_app;
-- Include SMS-only preferences in notification creation. All actual sending remains outside this function.
create or replace function app.notify(u uuid, ev text, ttl text, bdy text, lnk text, dat jsonb, dk text) returns uuid language plpgsql security definer set search_path=public as $$
declare nid uuid;
begin
 if app.pref(u,ev,'in_app')='off' and app.pref(u,ev,'push')='off' and app.pref(u,ev,'email')='off' and app.pref(u,ev,'sms')='off' then return null; end if;
 if not exists(select 1 from users where id=u and status='active') then return null; end if;
 insert into notifications(user_id,event_key,title,body,link,data,dedupe_key) values(u,ev,ttl,bdy,lnk,coalesce(dat,'{}'),dk)
 on conflict(user_id,dedupe_key) do nothing returning id into nid;
 if nid is not null then perform app.queue_notification_delivery(nid); end if;
 return nid;
end $$;
insert into notification_event_defaults values
 ('membership.status','immediate','off','immediate','off'),
 ('privacy.export_expired','immediate','off','off','off')
on conflict do nothing;
select app.grant_runtime();
