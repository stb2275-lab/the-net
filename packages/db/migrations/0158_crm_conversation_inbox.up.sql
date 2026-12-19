-- Ported from Engineering V30 (Steven, 19 December 2026 02:18 UTC: V30 instructions are the governing spec). CRM conversation inbox.
-- A business may explicitly associate a conversation with a private CRM contact.
-- This does not grant any team member access to the underlying personal conversation.
create table crm_inbox_threads (
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null references businesses(id) on delete cascade,
 conversation_id uuid not null references conversations(id) on delete cascade,
 contact_id uuid not null references crm_contacts(id) on delete cascade,
 linked_by uuid references users(id) on delete set null,
 status text not null default 'open' check(status in ('open','pending','resolved','archived')),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(business_id,conversation_id,contact_id)
);
create index crm_inbox_business on crm_inbox_threads(business_id,updated_at desc);
create index crm_inbox_contact on crm_inbox_threads(contact_id);
create table crm_inbox_notes (
 id uuid primary key default gen_random_uuid(),
 thread_id uuid not null references crm_inbox_threads(id) on delete cascade,
 author_id uuid references users(id) on delete set null,
 body_enc text not null check(length(body_enc) between 1 and 40000),
 request_key text not null check(length(request_key) between 16 and 100),
 created_at timestamptz not null default now(),
 unique(thread_id,request_key)
);
create index crm_inbox_note_thread on crm_inbox_notes(thread_id,created_at desc,id);
alter table crm_inbox_threads enable row level security;
alter table crm_inbox_notes enable row level security;
-- The ordinary CRM's break-glass grant is deliberately not a grant to internal inbox notes.
-- Sales representatives may only work their own or unassigned contact; assistants/finance are read-only.
create function app.crm_inbox_contact_access(b uuid,c uuid,writing boolean) returns boolean
language sql stable security definer set search_path=public,pg_temp as $$
 select app.biz_in_assoc(b) and exists(select 1 from crm_contacts k where k.id=c and k.business_id=b
  and (not writing or (k.archived_at is null and k.merged_into is null))
  and (app.biz_role(b) in ('owner','manager') or (app.biz_role(b)='sales_rep' and (k.owner_user_id is null or k.owner_user_id=app.uid()))
   or (not writing and app.biz_role(b) in ('assistant','finance'))))
$$;
create function app.crm_inbox_can_link(b uuid,c uuid,conv uuid) returns boolean
language sql stable security definer set search_path=public,pg_temp as $$
 select app.crm_inbox_contact_access(b,c,true) and app.in_conversation(conv)
 and exists(select 1 from crm_contacts k join conversation_members peer on peer.conversation_id=conv
  where k.id=c and k.business_id=b and peer.user_id<>app.uid() and peer.left_at is null and app.user_in_assoc(peer.user_id)
  and (k.linked_user_id is null or k.linked_user_id=peer.user_id)
  and (k.linked_business_id is null or (app.biz_in_assoc(k.linked_business_id) and exists(select 1 from business_members bm where bm.business_id=k.linked_business_id and bm.user_id=peer.user_id and bm.status='active'))))
$$;
create policy crm_inbox_thread_read on crm_inbox_threads for select using (app.crm_inbox_contact_access(business_id,contact_id,false));
create policy crm_inbox_thread_create on crm_inbox_threads for insert with check (linked_by=app.uid() and status='open' and app.crm_inbox_can_link(business_id,contact_id,conversation_id));
create policy crm_inbox_thread_update on crm_inbox_threads for update using (app.crm_inbox_contact_access(business_id,contact_id,true)) with check (app.crm_inbox_contact_access(business_id,contact_id,true));
-- Identity/association of the link cannot be reassigned, including through generic SQL.
create function app.freeze_crm_inbox_link() returns trigger language plpgsql as $$
begin
 if new.id is distinct from old.id or new.business_id is distinct from old.business_id or new.contact_id is distinct from old.contact_id
 or new.conversation_id is distinct from old.conversation_id or new.created_at is distinct from old.created_at
 or (new.linked_by is distinct from old.linked_by and new.linked_by is not null) then raise exception 'inbox_link_immutable' using errcode='23514'; end if;
 new.updated_at=clock_timestamp();
 return new;
end $$;
create trigger crm_inbox_freeze before update on crm_inbox_threads for each row execute function app.freeze_crm_inbox_link();
create policy crm_inbox_notes_read on crm_inbox_notes for select using (
 exists(select 1 from crm_inbox_threads i where i.id=thread_id and app.crm_inbox_contact_access(i.business_id,i.contact_id,false)));
create policy crm_inbox_notes_create on crm_inbox_notes for insert with check (author_id=app.uid() and exists(
 select 1 from crm_inbox_threads i where i.id=thread_id and i.status<>'archived' and app.crm_inbox_contact_access(i.business_id,i.contact_id,true)));
-- No note UPDATE or DELETE policy: notes cannot be edited or sent, and only FK deletion or privacy/system operations remove them.
select app.grant_runtime();
