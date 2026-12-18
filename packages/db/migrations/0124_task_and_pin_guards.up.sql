-- RR-149 (verifier notes on RR-141 and RR-143), defence in depth at the database for the runtime role (thenet_app).
-- Room tasks: the row rule lets the assignee, the adder or the host update a task; this trigger keeps the room, title, adder and creation
-- time, lets only the adder or the host reassign it or change its due date, and records done_by as the signed-in user.
-- Posts: only someone with content.moderate may pin or unpin (pinned_at, pinned_by, pin_until), and pinned_by is the signed-in user.
create function app.room_task_guard() returns trigger language plpgsql as $$
begin
  if current_user <> 'thenet_app' then return new; end if;
  if (new.id, new.room_id, new.title, new.created_by, new.created_at) is distinct from (old.id, old.room_id, old.title, old.created_by, old.created_at) then
    raise exception 'task details cannot change' using errcode = '42501';
  end if;
  if (new.assigned_to, new.due_on) is distinct from (old.assigned_to, old.due_on) and not (old.created_by = app.uid() or app.room_host(old.room_id)) then
    raise exception 'only the person who added the task or the room host can reassign it' using errcode = '42501';
  end if;
  if new.done_by is not null and new.done_by is distinct from old.done_by and new.done_by is distinct from app.uid() then
    raise exception 'a task is marked done as the signed-in user' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger room_task_guard before update on collab_room_tasks for each row execute function app.room_task_guard();

create function app.post_pin_guard() returns trigger language plpgsql as $$
begin
  if current_user <> 'thenet_app' then return new; end if;
  if (new.pinned_at, new.pinned_by, new.pin_until) is distinct from (old.pinned_at, old.pinned_by, old.pin_until) then
    if not app.has_perm('content.moderate') then
      raise exception 'only the office can pin posts' using errcode = '42501';
    end if;
    if new.pinned_by is not null and new.pinned_by is distinct from app.uid() then
      raise exception 'a post is pinned as the signed-in user' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
create trigger post_pin_guard before update on posts for each row execute function app.post_pin_guard();
select app.grant_runtime();
