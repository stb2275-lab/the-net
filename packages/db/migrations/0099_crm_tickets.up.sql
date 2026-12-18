-- RR-116 (C21-0296; matching member app R-121): customer support tickets on a CRM contact. A ticket says what the customer needs, has a
-- priority and the channel it came in on, and moves only along the allowed status steps. Resolving sets the resolved date and reopening
-- clears it. Notes are dated and are never edited or removed.
create table crm_tickets (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  contact_id uuid not null references crm_contacts(id) on delete cascade,
  subject text not null check (length(subject) between 1 and 160),
  description text check (length(description) <= 4000),
  priority text not null default 'normal' check (priority in ('urgent', 'high', 'normal', 'low')),
  channel text not null check (channel in ('email', 'phone', 'in_person', 'website', 'message', 'other')),
  status text not null default 'open' check (status in ('open', 'waiting', 'resolved', 'closed')),
  resolved_at timestamptz,
  owner_user_id uuid references users(id),
  created_by uuid not null references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index crm_tickets_biz on crm_tickets(business_id, status, created_at);
create index crm_tickets_contact on crm_tickets(contact_id, created_at desc);
create trigger crm_tickets_touch before update on crm_tickets for each row execute function app.touch();

-- Allowed moves: Open to Waiting on customer or Resolved; Waiting to Open or Resolved; Resolved to Closed or Open; Closed to Open.
create function app.ticket_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'open' then raise exception 'ticket_move_not_allowed' using errcode = '22023'; end if;
    new.resolved_at := null;
    return new;
  end if;
  if new.status is distinct from old.status then
    if not ((old.status = 'open' and new.status in ('waiting', 'resolved')) or (old.status = 'waiting' and new.status in ('open', 'resolved'))
         or (old.status = 'resolved' and new.status in ('closed', 'open')) or (old.status = 'closed' and new.status = 'open')) then
      raise exception 'ticket_move_not_allowed' using errcode = '22023';
    end if;
    if new.status = 'resolved' then new.resolved_at := now(); elsif new.status = 'open' then new.resolved_at := null; else new.resolved_at := old.resolved_at; end if;
  else
    new.resolved_at := old.resolved_at;
  end if;
  new.business_id := old.business_id; new.contact_id := old.contact_id; new.created_by := old.created_by; new.created_at := old.created_at;
  return new;
end $$;
create trigger crm_tickets_guard before insert or update on crm_tickets for each row execute function app.ticket_guard();

alter table crm_tickets enable row level security;
create policy ctk_r on crm_tickets for select using (app.crm_read(business_id, owner_user_id));
create policy ctk_i on crm_tickets for insert with check (app.crm_write(business_id, owner_user_id) and app.biz_in_assoc(business_id) and created_by = app.uid());
create policy ctk_u on crm_tickets for update using (app.crm_write(business_id, owner_user_id));

create table crm_ticket_notes (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references crm_tickets(id) on delete cascade,
  body text not null check (length(body) between 1 and 4000),
  author_user_id uuid not null references users(id),
  created_at timestamptz not null default now()
);
create index crm_ticket_notes_ticket on crm_ticket_notes(ticket_id, created_at);
alter table crm_ticket_notes enable row level security;
create policy ctn_r on crm_ticket_notes for select using (exists (select 1 from crm_tickets t where t.id = ticket_id));
create policy ctn_i on crm_ticket_notes for insert with check (author_user_id = app.uid()
  and exists (select 1 from crm_tickets t where t.id = ticket_id and app.crm_write(t.business_id, t.owner_user_id)));

select app.grant_runtime();
