-- RR-222 (S25-0392 Track: completed collaborations): either business marks an accepted collaboration done, with an optional line on what
-- came of it. Completed collaborations are counted for both businesses.
alter table member_connections drop constraint member_connections_status_check;
alter table member_connections add constraint member_connections_status_check check (status in ('pending','accepted','declined','revoked','completed'));
alter table member_connections add column completed_at timestamptz, add column completed_by uuid references businesses(id), add column outcome text check (outcome is null or length(outcome) <= 500);
create or replace function app.member_connection_view(cid uuid,actor uuid) returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare c member_connections; partner uuid;
begin
 if app.uid() is null or not app.biz_in_assoc(actor) or not coalesce(app.biz_manage(actor),false) then return null;end if;
 select * into c from member_connections where id=cid and association_id=app.cur_assoc() and actor in (sender_id,recipient_id);
 if not found then return null;end if;
 partner:=case when actor=c.sender_id then c.recipient_id else c.sender_id end;
 return jsonb_build_object('id',c.id,'kind',c.kind,'status',c.status,'purpose',c.purpose,'role',c.role,'deadline',c.deadline,'revision',c.revision,
 'myProposal',c.proposed_by=actor,'outgoing',actor=c.sender_id,'partnerId',partner,'partnerName',(select display_name from businesses where id=partner),
 'completedAt',c.completed_at,'outcome',c.outcome,'completedByMe',c.completed_by=actor);
end $$;
create or replace function app.change_member_connection(cid uuid,actor uuid,expected int,action text,p text,r text,d timestamptz) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare c member_connections; partner uuid;
begin
 if app.uid() is null or not coalesce(app.biz_manage(actor),false) or not app.biz_in_assoc(actor) then return jsonb_build_object('error','connection_unavailable');end if;
 select * into c from member_connections where id=cid and association_id=app.cur_assoc() and actor in (sender_id,recipient_id) for update;
 if not found then return jsonb_build_object('error','connection_unavailable');end if;
 if expected<>c.revision then return jsonb_build_object('error','proposal_changed');end if;
 partner:=case when actor=c.sender_id then c.recipient_id else c.sender_id end;
 if action='complete' and c.status='accepted' then
  update member_connections set status='completed',completed_at=now(),completed_by=actor,outcome=nullif(left(trim(coalesce(p,'')),500),''),revision=revision+1,changed_at=now() where id=cid;
 elsif action='revoke' and c.status in ('pending','accepted') then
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
revoke all on function app.member_connection_view(uuid,uuid),app.change_member_connection(uuid,uuid,int,text,text,text,timestamptz) from public;
select app.grant_runtime();
