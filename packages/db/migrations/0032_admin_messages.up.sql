-- Admin messages (Steven, 16 December 2026): administrators message members from inside the CRM, with no limit on how many members.
-- Messages are delivered in the app only. Each recipient gets an in-app notification. Nothing is sent by email or text from here.
-- Members can reply. Replies go back to the association's administrators who hold members.message.
update admin_roles set permissions = array_append(permissions, 'members.message')
  where name in ('Membership administrator', 'Association owner', 'Member support') and not ('members.message' = any(permissions));

create table admin_messages (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  sent_by uuid not null references users(id),
  subject text not null check (length(subject) between 1 and 160),
  body_enc text not null,
  audience jsonb not null,
  recipient_count int not null default 0,
  created_at timestamptz not null default now()
);
create index admin_messages_assoc on admin_messages(association_id, created_at desc);

create table admin_message_recipients (
  message_id uuid not null references admin_messages(id) on delete cascade,
  association_id uuid not null default app.cur_assoc() references associations(id),
  user_id uuid not null references users(id) on delete cascade,
  business_id uuid references businesses(id) on delete set null,
  read_at timestamptz,
  archived_at timestamptz,
  primary key (message_id, user_id)
);
create index admin_message_recipients_user on admin_message_recipients(user_id, message_id);

create table admin_message_replies (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  message_id uuid not null references admin_messages(id) on delete cascade,
  member_user_id uuid not null references users(id) on delete cascade,
  sender_id uuid not null references users(id),
  body_enc text not null,
  created_at timestamptz not null default now(),
  read_by_admin_at timestamptz
);
create index admin_message_replies_thread on admin_message_replies(message_id, member_user_id, created_at);

create or replace function app.admin_message_recipient(m uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from admin_message_recipients where message_id = m and user_id = app.uid()) $$;

insert into notification_event_defaults(event_key, in_app, push, email, sms) values
  ('admin.message', 'immediate', 'off', 'off', 'off'),
  ('admin.message.reply', 'immediate', 'off', 'off', 'off')
on conflict (event_key) do nothing;

alter table admin_messages enable row level security;
alter table admin_message_recipients enable row level security;
alter table admin_message_replies enable row level security;
create policy assoc_scope on admin_messages as restrictive for all using (app.cur_assoc() is null or association_id = app.cur_assoc()) with check (association_id = app.cur_assoc());
create policy assoc_scope on admin_message_recipients as restrictive for all using (app.cur_assoc() is null or association_id = app.cur_assoc()) with check (association_id = app.cur_assoc());
create policy assoc_scope on admin_message_replies as restrictive for all using (app.cur_assoc() is null or association_id = app.cur_assoc()) with check (association_id = app.cur_assoc());
create policy am_r on admin_messages for select using (app.has_perm('members.message') or app.admin_message_recipient(id));
create policy am_i on admin_messages for insert with check (app.has_perm('members.message') and sent_by = app.uid());
create policy am_u on admin_messages for update using (app.has_perm('members.message'));
create policy amr_r on admin_message_recipients for select using (app.has_perm('members.message') or user_id = app.uid());
create policy amr_i on admin_message_recipients for insert with check (app.has_perm('members.message'));
create policy amr_u on admin_message_recipients for update using (user_id = app.uid());
create policy amp_r on admin_message_replies for select using (app.has_perm('members.message') or member_user_id = app.uid());
create policy amp_i on admin_message_replies for insert with check (sender_id = app.uid() and
  ((member_user_id = app.uid() and app.admin_message_recipient(message_id)) or app.has_perm('members.message')));
create policy amp_u on admin_message_replies for update using (app.has_perm('members.message'));
select app.grant_runtime();
