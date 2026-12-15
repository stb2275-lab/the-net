-- Notification and communication engine storage. Every outbound email, SMS and push passes through outbound_messages.
-- Delivery is controlled by COMMUNICATIONS_MODE; in outbox_only nothing leaves the platform.
create table notification_settings (
  user_id uuid primary key references users(id) on delete cascade,
  quiet_start time,
  quiet_end time,
  digest_hour smallint not null default 8 check (digest_hour between 0 and 23),
  weekly_digest_dow smallint not null default 1 check (weekly_digest_dow between 0 and 6),
  updated_at timestamptz not null default now()
);

create table notification_preferences (
  user_id uuid not null references users(id) on delete cascade,
  event_key text not null,
  channel text not null check (channel in ('in_app','push','email','sms')),
  mode text not null check (mode in ('immediate','daily','weekly','off')),
  primary key (user_id, event_key, channel)
);

create table notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  event_key text not null,
  title text not null,
  body text,
  link text,
  data jsonb not null default '{}',
  dedupe_key text not null,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  unique (user_id, dedupe_key)
);
create index notifications_unread on notifications(user_id, created_at desc) where read_at is null;

create table push_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  expo_push_token text not null unique,
  platform text not null check (platform in ('ios','android')),
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);

create table suppressions (
  address text not null,
  channel text not null check (channel in ('email','sms')),
  reason text not null check (reason in ('unsubscribe','bounce','complaint','stop_keyword','admin')),
  created_at timestamptz not null default now(),
  primary key (address, channel)
);

create table outbound_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references users(id) on delete set null,
  channel text not null check (channel in ('email','sms','push')),
  to_address text not null,
  template_key text not null,
  locale text not null default 'en',
  subject text,
  body_text text not null,
  is_marketing boolean not null default false,
  consent_record_id bigint references consent_records(id),
  dedupe_key text not null unique,
  status text not null default 'queued' check (status in ('queued','held','sending','sent','delivered','failed','suppressed','bounced')),
  hold_reason text,
  attempts int not null default 0,
  next_attempt_at timestamptz not null default now(),
  provider text,
  provider_message_id text,
  last_error text,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  delivered_at timestamptz,
  check (not is_marketing or consent_record_id is not null)
);
create index outbound_due on outbound_messages(next_attempt_at) where status = 'queued';

alter table notification_settings enable row level security;
create policy ns_self on notification_settings using (user_id = app.uid()) with check (user_id = app.uid());
alter table notification_preferences enable row level security;
create policy np_self on notification_preferences using (user_id = app.uid()) with check (user_id = app.uid());
alter table notifications enable row level security;
create policy n_self on notifications using (user_id = app.uid()) with check (user_id = app.uid());
alter table push_devices enable row level security;
create policy pd_self on push_devices using (user_id = app.uid()) with check (user_id = app.uid());
alter table outbound_messages enable row level security;
create policy om_read on outbound_messages for select using (user_id = app.uid() or app.has_perm('support.manage'));
create policy om_insert on outbound_messages for insert with check (true);
alter table suppressions enable row level security;
create policy sup_insert on suppressions for insert with check (true);
create policy sup_read on suppressions for select using (app.has_perm('support.manage'));

create or replace function app.is_suppressed(addr text, ch text) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from suppressions where address = lower(addr) and channel = ch) $$;

select app.grant_runtime();
