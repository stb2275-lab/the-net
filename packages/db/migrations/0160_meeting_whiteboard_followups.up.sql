-- V30 0061 meeting whiteboard follow-ups, ported. Helper functions from V30 0057/0060 that this port needs.
create function app.event_invite_host(e uuid) returns boolean language sql stable security definer set search_path=public,pg_temp as $$
 select exists(select 1 from events x where x.id=e and x.association_id=app.cur_assoc()
  and app.biz_role(x.organizer_business_id) in ('owner','manager') and app.biz_listed(x.organizer_business_id))
$$;
create function app.launch_member(b uuid) returns boolean language sql stable security definer set search_path=public,pg_temp as $$
 select app.biz_in_assoc(b) and app.biz_listed(b) and app.biz_role(b) in ('owner','manager')
$$;
revoke all on function app.event_invite_host(uuid),app.launch_member(uuid) from public;
-- Link existing whiteboards to canonical events, and notes to canonical private CRM tasks.
alter table whiteboards add column event_id uuid unique references events(id) on delete set null;
alter table whiteboard_notes drop constraint whiteboard_notes_lane_check;
alter table whiteboard_notes add constraint whiteboard_notes_lane_check check(lane in ('ideas','doing','done','questions','decisions','offers','needs'));
alter table whiteboard_notes add column followup_task_id uuid unique references crm_tasks(id) on delete set null,
 add column contribution_key uuid;
create unique index whiteboard_contribution_key on whiteboard_notes(board_id,author_user_id,contribution_key) where contribution_key is not null;
-- Note policies previously relied solely on board membership; explicitly require association scope.
create or replace function app.board_ok(b uuid) returns boolean language sql stable security definer set search_path=public,pg_temp as $$
 select exists(select 1 from whiteboards w where w.id=b and w.association_id=app.cur_assoc()
 and ((w.business_id is not null and app.in_biz(w.business_id)) or (w.room_id is not null and app.room_member(w.room_id))))
$$;
create policy wn_scope on whiteboard_notes as restrictive for all using(app.board_ok(board_id)) with check(app.board_ok(board_id));
-- A meeting board must belong to its event's organizer, within the same association.
create function app.meeting_board_guard() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if new.event_id is not null and not exists(select 1 from events e where e.id=new.event_id and e.organizer_business_id=new.business_id
 and new.room_id is null and e.association_id=new.association_id) then raise exception 'invalid_meeting_board' using errcode='23514'; end if;
 return new;
end $$;
create trigger wb_meeting_guard before insert or update on whiteboards for each row execute function app.meeting_board_guard();
-- The note-to-task reference cannot cross businesses or be attached to a room board.
create function app.meeting_task_guard() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if new.followup_task_id is not null and not exists(select 1 from whiteboards w join crm_tasks t on t.business_id=w.business_id
 where w.id=new.board_id and t.id=new.followup_task_id and t.origin='whiteboard') then raise exception 'invalid_whiteboard_followup' using errcode='23514'; end if;
 return new;
end $$;
create trigger wn_meeting_task_guard before insert or update on whiteboard_notes for each row execute function app.meeting_task_guard();
create function app.meeting_task_sync() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if new.status is distinct from old.status and new.origin='whiteboard' then
  if new.status='done' then update whiteboard_notes set lane='done' where followup_task_id=new.id;
  elsif new.status='open' then update whiteboard_notes set lane='doing' where followup_task_id=new.id; end if;
 end if;
 return new;
end $$;
create trigger meeting_task_sync after update of status on crm_tasks for each row execute function app.meeting_task_sync();
-- Attendees may share their own contribution with the organizer without seeing private notes or CRM data.
create function app.meeting_contribution_board(eid uuid) returns uuid language sql stable security definer set search_path=public,pg_temp as $$
 select w.id from whiteboards w join events e on e.id=w.event_id
 where e.id=eid and e.association_id=app.cur_assoc() and w.association_id=e.association_id
 and not w.archived and e.status in ('published','completed') and app.active_member()
 and exists(select 1 from event_registrations r where r.event_id=e.id and r.user_id=app.uid() and r.status='confirmed')
$$;
create function app.meeting_contribute(eid uuid,l text,b text,k uuid) returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare bid uuid; nid uuid;
begin
 if l not in ('offers','needs','ideas') or length(trim(b)) not between 1 and 1000 or k is null then return null; end if;
 bid:=app.meeting_contribution_board(eid);
 if bid is null then return null; end if;
 perform 1 from whiteboards where id=bid and not archived for update;
 if not found or app.meeting_contribution_board(eid) is distinct from bid then return null; end if;
 insert into whiteboard_notes(board_id,author_user_id,lane,body,contribution_key)
 values(bid,app.uid(),l,trim(b),k)
 on conflict(board_id,author_user_id,contribution_key) where contribution_key is not null do nothing returning id into nid;
 if nid is null then select id into nid from whiteboard_notes where board_id=bid and author_user_id=app.uid() and contribution_key=k; end if;
 update whiteboards set updated_at=now() where id=bid;
 return nid;
end $$;
revoke all on function app.meeting_board_guard(),app.meeting_task_guard(),app.meeting_task_sync(),app.meeting_contribution_board(uuid),app.meeting_contribute(uuid,text,text,uuid) from public;
insert into notification_event_defaults(event_key,in_app,push,email,sms) values('whiteboard.followup','immediate','off','off','off') on conflict do nothing;
select app.grant_runtime();
