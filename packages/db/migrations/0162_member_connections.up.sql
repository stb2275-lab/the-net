-- V30 0044 member connections, collaboration invitations only. Card exchanges are already built here (card_exchanges, RR-32),
-- so the card kind and its token columns are left out.
create table member_connections (
 id uuid primary key default gen_random_uuid(),
 association_id uuid not null default app.cur_assoc() references associations(id),
 sender_id uuid not null references businesses(id) on delete cascade,
 recipient_id uuid not null references businesses(id) on delete cascade,
 kind text not null default 'collaboration' check(kind in ('collaboration')),
 purpose text not null check(length(purpose) between 3 and 2000),
 role text not null check(length(role) between 1 and 160),
 deadline timestamptz not null,
 proposed_by uuid not null references businesses(id),
 status text not null default 'pending' check(status in ('pending','accepted','declined','revoked')),
 revision integer not null default 1,
 created_at timestamptz not null default now(),
 changed_at timestamptz not null default now(),
 check(sender_id<>recipient_id),
 check(proposed_by in (sender_id,recipient_id))
);
create unique index connection_active_pair on member_connections(association_id,kind,least(sender_id,recipient_id),greatest(sender_id,recipient_id)) where status in ('pending','accepted');
alter table member_connections enable row level security;
create policy connection_read on member_connections for select using(association_id=app.cur_assoc() and (app.biz_manage(sender_id) or app.biz_manage(recipient_id)));
-- Only the narrow functions below may create or change a connection.
create function app.create_member_connection(sender uuid,recipient uuid,p text,r text,d timestamptz) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare id_out uuid;
begin
 if app.uid() is null or sender=recipient or not coalesce(app.biz_manage(sender),false) or not app.biz_listed(sender) or not app.biz_listed(recipient) or not app.biz_in_assoc(sender) or not app.biz_in_assoc(recipient) then return jsonb_build_object('error','connection_not_eligible');end if;
 if p is null or length(trim(p))<3 or r is null or length(trim(r))<1 or d is null or d<=now() then return jsonb_build_object('error','invalid_proposal');end if;
 insert into member_connections(association_id,sender_id,recipient_id,purpose,role,deadline,proposed_by)
 values(app.cur_assoc(),sender,recipient,trim(p),trim(r),d,sender)
 on conflict do nothing returning id into id_out;
 if id_out is null then return jsonb_build_object('error','connection_already_open');end if;
 return jsonb_build_object('id',id_out);
end $$;
create function app.member_connection_view(cid uuid,actor uuid) returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare c member_connections; partner uuid;
begin
 if app.uid() is null or not app.biz_in_assoc(actor) or not coalesce(app.biz_manage(actor),false) then return null;end if;
 select * into c from member_connections where id=cid and association_id=app.cur_assoc() and actor in (sender_id,recipient_id);
 if not found then return null;end if;
 partner:=case when actor=c.sender_id then c.recipient_id else c.sender_id end;
 return jsonb_build_object('id',c.id,'kind',c.kind,'status',c.status,'purpose',c.purpose,'role',c.role,'deadline',c.deadline,'revision',c.revision,
 'myProposal',c.proposed_by=actor,'outgoing',actor=c.sender_id,'partnerId',partner,'partnerName',(select display_name from businesses where id=partner));
end $$;
create function app.change_member_connection(cid uuid,actor uuid,expected int,action text,p text,r text,d timestamptz) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare c member_connections; partner uuid;
begin
 if app.uid() is null or not coalesce(app.biz_manage(actor),false) or not app.biz_in_assoc(actor) then return jsonb_build_object('error','connection_unavailable');end if;
 select * into c from member_connections where id=cid and association_id=app.cur_assoc() and actor in (sender_id,recipient_id) for update;
 if not found then return jsonb_build_object('error','connection_unavailable');end if;
 if expected<>c.revision then return jsonb_build_object('error','proposal_changed');end if;
 partner:=case when actor=c.sender_id then c.recipient_id else c.sender_id end;
 if action='revoke' and c.status in ('pending','accepted') then
  update member_connections set status='revoked',revision=revision+1,changed_at=now() where id=cid;
 elsif c.status='pending' and c.proposed_by<>actor and app.biz_listed(actor) and app.biz_listed(partner) then
  if action='decline' then update member_connections set status='declined',revision=revision+1,changed_at=now() where id=cid;
  elsif action='accept' then
   if c.deadline<=now() then return jsonb_build_object('error','proposal_expired');end if;
   update member_connections set status='accepted',revision=revision+1,changed_at=now() where id=cid;
  elsif action='counter' and p is not null and length(trim(p))>=3 and r is not null and length(trim(r))>=1 and d>now() then
   update member_connections set purpose=trim(p),role=trim(r),deadline=d,proposed_by=actor,revision=revision+1,changed_at=now() where id=cid;
  else return jsonb_build_object('error','invalid_action');end if;
 else return jsonb_build_object('error','invalid_action');end if;
 return jsonb_build_object('id',cid,'partnerId',partner);
end $$;
revoke all on function app.create_member_connection(uuid,uuid,text,text,timestamptz),app.member_connection_view(uuid,uuid),app.change_member_connection(uuid,uuid,int,text,text,text,timestamptz) from public;
insert into notification_event_defaults(event_key,in_app,push,email,sms) values('member.connection','immediate','off','off','off') on conflict do nothing;
select app.grant_runtime();
