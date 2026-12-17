-- Leadership portal (Steven, 16 December 2026: "make the CRM has leadership portal login and only them with messaging inside and emails to send to each other";
-- card answered Approve, full option). Leaders are board seat holders, association administrators and anyone the office adds.
-- Leaders get their own sign-in page, private leadership mail with To, CC and replies, and email buttons that open the leader's own email program.
-- Nothing here sends email: mail stays inside THE NET and the email buttons are mailto links.
update admin_roles set permissions = array_append(permissions, 'leadership.manage')
  where key in ('membership_admin', 'association_owner') and not ('leadership.manage' = any(permissions));

create table leadership_members (
  association_id uuid not null default app.cur_assoc() references associations(id),
  user_id uuid not null references users(id) on delete cascade,
  title text not null check (length(title) between 2 and 80),
  added_by uuid not null references users(id),
  added_at timestamptz not null default now(),
  removed_at timestamptz,
  removed_by uuid references users(id),
  primary key (association_id, user_id)
);

-- A leader in the current association, by any of the three routes. Board and added leaders need no multifactor session to read mail;
-- managing the leader list still needs an administrator permission, which does.
create or replace function app.is_leader(u uuid) returns boolean language sql stable security definer set search_path = public as $$
  select u is not null and app.cur_assoc() is not null and (
    exists (select 1 from board_seats s where s.user_id = u and s.association_id = app.cur_assoc() and s.active and (s.term_end is null or s.term_end >= current_date))
    or exists (select 1 from admin_role_assignments a where a.user_id = u and a.revoked_at is null and (a.association_id is null or a.association_id = app.cur_assoc()))
    or exists (select 1 from leadership_members l where l.user_id = u and l.association_id = app.cur_assoc() and l.removed_at is null)) $$;

-- Leaders see each other's names, account emails and how each one is a leader. Nobody else gets this list.
create or replace function app.leader_directory() returns table(user_id uuid, display_name text, email text, roles text[])
language sql stable security definer set search_path = public as $$
  with l as (
    select s.user_id, 'Board: ' || s.title r from board_seats s where s.association_id = app.cur_assoc() and s.active and (s.term_end is null or s.term_end >= current_date)
    union all select a.user_id, 'Administrator: ' || ro.name from admin_role_assignments a join admin_roles ro on ro.id = a.role_id
      where a.revoked_at is null and (a.association_id is null or a.association_id = app.cur_assoc())
    union all select m.user_id, 'Leadership: ' || m.title from leadership_members m where m.association_id = app.cur_assoc() and m.removed_at is null)
  select u.id, u.display_name, u.email::text, array_agg(distinct l.r order by l.r)
  from l join users u on u.id = l.user_id
  where app.is_leader(app.uid()) and u.status = 'active'
  group by u.id, u.display_name, u.email order by u.display_name $$;

create table leader_mail_threads (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  subject text not null check (length(subject) between 1 and 160),
  created_by uuid not null references users(id),
  created_at timestamptz not null default now(),
  last_message_at timestamptz not null default now()
);
create table leader_mail_messages (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  thread_id uuid not null references leader_mail_threads(id) on delete cascade,
  sender_id uuid not null references users(id),
  body_enc text not null,
  created_at timestamptz not null default now()
);
create index leader_mail_messages_thread on leader_mail_messages(thread_id, created_at);
create table leader_mail_recipients (
  message_id uuid not null references leader_mail_messages(id) on delete cascade,
  association_id uuid not null default app.cur_assoc() references associations(id),
  thread_id uuid not null references leader_mail_threads(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  kind text not null check (kind in ('to','cc')),
  read_at timestamptz,
  primary key (message_id, user_id)
);
create index leader_mail_recipients_user on leader_mail_recipients(user_id, thread_id);
-- Archive is per person and per thread.
create table leader_mail_archive (
  thread_id uuid not null references leader_mail_threads(id) on delete cascade,
  association_id uuid not null default app.cur_assoc() references associations(id),
  user_id uuid not null references users(id) on delete cascade,
  archived_at timestamptz not null default now(),
  primary key (thread_id, user_id)
);

create or replace function app.leader_mail_party(th uuid) returns boolean language sql stable security definer set search_path = public as $$
  select app.is_leader(app.uid()) and (
    exists (select 1 from leader_mail_messages m where m.thread_id = th and m.sender_id = app.uid())
    or exists (select 1 from leader_mail_recipients r where r.thread_id = th and r.user_id = app.uid())) $$;

-- Names on old mail, for people who were leaders when they wrote or received it, shown only to leaders on that same mail.
create or replace function app.leader_names(ids uuid[]) returns table(id uuid, display_name text) language sql stable security definer set search_path = public as $$
  select u.id, u.display_name from users u where u.id = any(ids) and app.is_leader(app.uid()) and exists (
    select 1 from leader_mail_messages m where (m.sender_id = u.id or exists (select 1 from leader_mail_recipients r where r.message_id = m.id and r.user_id = u.id))
      and app.leader_mail_party(m.thread_id)) $$;
create or replace function app.leader_thread_creator(th uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from leader_mail_threads t where t.id = th and t.created_by = app.uid()) $$;
insert into notification_event_defaults(event_key, in_app, push, email, sms) values ('leader.mail', 'immediate', 'off', 'off', 'off')
on conflict (event_key) do nothing;

alter table leadership_members enable row level security;
alter table leader_mail_threads enable row level security;
alter table leader_mail_messages enable row level security;
alter table leader_mail_recipients enable row level security;
alter table leader_mail_archive enable row level security;
create policy assoc_scope on leadership_members as restrictive for all using (app.cur_assoc() is null or association_id = app.cur_assoc()) with check (association_id = app.cur_assoc());
create policy assoc_scope on leader_mail_threads as restrictive for all using (app.cur_assoc() is null or association_id = app.cur_assoc()) with check (association_id = app.cur_assoc());
create policy assoc_scope on leader_mail_messages as restrictive for all using (app.cur_assoc() is null or association_id = app.cur_assoc()) with check (association_id = app.cur_assoc());
create policy assoc_scope on leader_mail_recipients as restrictive for all using (app.cur_assoc() is null or association_id = app.cur_assoc()) with check (association_id = app.cur_assoc());
create policy assoc_scope on leader_mail_archive as restrictive for all using (app.cur_assoc() is null or association_id = app.cur_assoc()) with check (association_id = app.cur_assoc());
create policy lm_r on leadership_members for select using (app.is_leader(app.uid()) or app.has_perm('leadership.manage'));
create policy lm_i on leadership_members for insert with check (app.has_perm('leadership.manage') and added_by = app.uid());
create policy lm_u on leadership_members for update using (app.has_perm('leadership.manage'));
create policy lmt_r on leader_mail_threads for select using (app.leader_mail_party(id) or (created_by = app.uid() and app.is_leader(app.uid())));
create policy lmt_i on leader_mail_threads for insert with check (app.is_leader(app.uid()) and created_by = app.uid());
create policy lmt_u on leader_mail_threads for update using (app.leader_mail_party(id));
create policy lmm_r on leader_mail_messages for select using (app.leader_mail_party(thread_id) or (sender_id = app.uid() and app.is_leader(app.uid())));
create policy lmm_i on leader_mail_messages for insert with check (app.is_leader(app.uid()) and sender_id = app.uid()
  and (app.leader_mail_party(thread_id) or app.leader_thread_creator(thread_id)));
create policy lmr_r on leader_mail_recipients for select using (app.leader_mail_party(thread_id));
create policy lmr_i on leader_mail_recipients for insert with check (app.is_leader(app.uid()) and app.is_leader(user_id)
  and exists (select 1 from leader_mail_messages m where m.id = message_id and m.sender_id = app.uid()));
create policy lmr_u on leader_mail_recipients for update using (user_id = app.uid());
create policy lma_r on leader_mail_archive for select using (user_id = app.uid());
create policy lma_i on leader_mail_archive for insert with check (user_id = app.uid() and app.leader_mail_party(thread_id));
create policy lma_d on leader_mail_archive for delete using (user_id = app.uid());
select app.grant_runtime();
