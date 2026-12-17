-- R-06 Bring Three follow-ups (MBP 37): an internal follow-up task three days after an invitation goes out and a final task after seven, with
-- editable timing. Follow-ups stop on reply, opt-out, decline, expiry, enrollment or a manual pause, and open follow-up tasks are cancelled when
-- that happens. Contacts who opt out stay suppressed for every member across later invitations and imports. Each task has a unique key, so a
-- restart never creates the same reminder twice.
alter table bring_three_invites add column replied_at timestamptz, add column opted_out_at timestamptz, add column paused_at timestamptz;

create table bring_three_settings (
  business_id uuid primary key references businesses(id) on delete cascade,
  association_id uuid not null default app.cur_assoc() references associations(id),
  first_days int not null default 3 check (first_days between 1 and 30),
  final_days int not null default 7 check (final_days between 2 and 60),
  updated_by uuid references users(id),
  updated_at timestamptz not null default now(),
  check (final_days > first_days)
);
alter table bring_three_settings enable row level security;
create policy assoc_scope on bring_three_settings as restrictive for all using (app.cur_assoc() is null or association_id = app.cur_assoc()) with check (association_id = app.cur_assoc());
create policy b3s_r on bring_three_settings for select using (app.in_biz(business_id));
create policy b3s_w on bring_three_settings for all using (app.biz_manage(business_id)) with check (app.biz_manage(business_id));

-- Suppression list for the association. Members cannot read it; they can only ask whether a contact is suppressed.
create table bring_three_suppressions (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  email citext,
  phone text,
  invite_id uuid references bring_three_invites(id) on delete set null,
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  check (email is not null or phone is not null)
);
create unique index b3_supp_email on bring_three_suppressions(association_id, email) where email is not null;
create unique index b3_supp_phone on bring_three_suppressions(association_id, phone) where phone is not null;
alter table bring_three_suppressions enable row level security;
create policy assoc_scope on bring_three_suppressions as restrictive for all using (app.cur_assoc() is null or association_id = app.cur_assoc()) with check (association_id = app.cur_assoc());
create policy b3x_r on bring_three_suppressions for select using (app.has_perm('content.moderate'));
create policy b3x_i on bring_three_suppressions for insert with check (created_by = app.uid() and app.active_member());

create or replace function app.b3_digits(p text) returns text language sql immutable as $$ select nullif(regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g'), '') $$;
create or replace function app.b3_suppressed(e text, p text) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from bring_three_suppressions s where (app.cur_assoc() is null or s.association_id = app.cur_assoc())
    and ((e is not null and s.email = e::citext) or (app.b3_digits(p) is not null and s.phone = app.b3_digits(p)))) $$;
select app.grant_runtime();
