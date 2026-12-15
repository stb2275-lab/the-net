-- THE NET Social: feed, reactions, comments, reposts, follows, polls, messaging and moderation (Prompts 05, 06 and 20).

create table posts (
  id uuid primary key default gen_random_uuid(),
  author_user_id uuid not null references users(id),
  business_id uuid references businesses(id) on delete cascade,
  kind text not null check (kind in ('announcement','text','photo','video','product_demo','success_story','promotion','education','opportunity',
    'collaboration','referral_request','job','community','poll','event','intro_video','spotlight','repost')),
  body text not null default '' check (length(body) <= 5000),
  locale text not null default 'en' check (locale in ('en','es')),
  visibility text not null default 'members' check (visibility in ('public','members')),
  status text not null default 'draft' check (status in ('draft','scheduled','published','removed','deleted')),
  scheduled_at timestamptz,
  published_at timestamptz,
  edited_at timestamptz,
  deleted_at timestamptz,
  removed_reason text,
  repost_of uuid references posts(id) on delete set null,
  quote_of uuid references posts(id) on delete set null,
  event_id uuid,
  listing_id uuid references listings(id) on delete set null,
  sponsor_campaign_id uuid,
  sponsored_label text,
  link_url text check (link_url is null or link_url ~ '^https://'),
  industry_id int references industries(id),
  city text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  search tsvector generated always as (to_tsvector('simple', coalesce(body,''))) stored,
  check (status <> 'scheduled' or scheduled_at is not null),
  check (sponsor_campaign_id is null or sponsored_label is not null)
);
create index posts_feed on posts(published_at desc, id) where status = 'published';
create index posts_author on posts(author_user_id, created_at desc);
create index posts_business on posts(business_id, published_at desc);
create index posts_due on posts(scheduled_at) where status = 'scheduled';
create index posts_search on posts using gin(search);
create trigger posts_touch before update on posts for each row execute function app.touch();

create table post_media (
  post_id uuid not null references posts(id) on delete cascade,
  asset_id uuid not null references media_assets(id) on delete cascade,
  sort int not null default 0,
  primary key (post_id, asset_id)
);
create table post_hashtags (
  post_id uuid not null references posts(id) on delete cascade,
  tag text not null check (tag ~ '^[a-z0-9_áéíóúñü]{1,60}$'),
  primary key (post_id, tag)
);
create index hashtags_tag on post_hashtags(tag);
create table post_mentions (
  post_id uuid not null references posts(id) on delete cascade,
  user_id uuid references users(id) on delete cascade,
  business_id uuid references businesses(id) on delete cascade,
  check ((user_id is null) <> (business_id is null))
);
create unique index post_mentions_u on post_mentions(post_id, coalesce(user_id, business_id));

create table poll_options (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references posts(id) on delete cascade,
  label text not null check (length(label) between 1 and 120),
  sort int not null
);
create table poll_votes (
  post_id uuid not null references posts(id) on delete cascade,
  option_id uuid not null references poll_options(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  voted_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

create table reactions (
  post_id uuid not null references posts(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  kind text not null check (kind in ('like','celebrate','support','insightful','curious')),
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

create table comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references posts(id) on delete cascade,
  parent_id uuid references comments(id) on delete cascade,
  author_user_id uuid not null references users(id),
  body text not null check (length(body) between 1 and 3000),
  status text not null default 'published' check (status in ('published','removed','deleted')),
  created_at timestamptz not null default now(),
  edited_at timestamptz
);
create index comments_post on comments(post_id, created_at);

create table saved_posts (
  user_id uuid not null references users(id) on delete cascade,
  post_id uuid not null references posts(id) on delete cascade,
  saved_at timestamptz not null default now(),
  primary key (user_id, post_id)
);

create table follows (
  follower_id uuid not null references users(id) on delete cascade,
  target_type text not null check (target_type in ('user','business')),
  target_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (follower_id, target_type, target_id)
);
create index follows_target on follows(target_type, target_id);

create table blocks (
  user_id uuid not null references users(id) on delete cascade,
  blocked_user_id uuid not null references users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, blocked_user_id),
  check (user_id <> blocked_user_id)
);
create table mutes (
  user_id uuid not null references users(id) on delete cascade,
  target_type text not null check (target_type in ('user','business','hashtag')),
  target_key text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, target_type, target_key)
);

create or replace function app.blocked_between(a uuid, b uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from blocks where (user_id = a and blocked_user_id = b) or (user_id = b and blocked_user_id = a)) $$;

-- Engagement counts kept by trigger so feeds never compute or display a number that was not recorded.
create table post_stats (
  post_id uuid primary key references posts(id) on delete cascade,
  reactions int not null default 0,
  comments int not null default 0,
  reposts int not null default 0,
  saves int not null default 0
);
create or replace function app.post_stats_bump() returns trigger language plpgsql security definer set search_path = public as $$
declare pid uuid; col text; d int;
begin
  if tg_op = 'INSERT' then d := 1; else d := -1; end if;
  if tg_table_name = 'reactions' then col := 'reactions'; pid := coalesce(new.post_id, old.post_id);
  elsif tg_table_name = 'comments' then col := 'comments'; pid := coalesce(new.post_id, old.post_id);
  elsif tg_table_name = 'saved_posts' then col := 'saves'; pid := coalesce(new.post_id, old.post_id);
  end if;
  insert into post_stats(post_id) values (pid) on conflict do nothing;
  execute format('update post_stats set %I = greatest(0, %I + $1) where post_id = $2', col, col) using d, pid;
  return null;
end $$;
create trigger reactions_stats after insert or delete on reactions for each row execute function app.post_stats_bump();
create trigger comments_stats after insert or delete on comments for each row execute function app.post_stats_bump();
create trigger saves_stats after insert or delete on saved_posts for each row execute function app.post_stats_bump();
create or replace function app.repost_stats() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'published' and (tg_op = 'INSERT' or old.status <> 'published') and coalesce(new.repost_of, new.quote_of) is not null then
    insert into post_stats(post_id, reposts) values (coalesce(new.repost_of, new.quote_of), 1) on conflict (post_id) do update set reposts = post_stats.reposts + 1;
  end if;
  return null;
end $$;
create trigger posts_repost_stats after insert or update of status on posts for each row execute function app.repost_stats();

-- Messaging. Bodies are encrypted by the API with AES-256-GCM before storage.
create table conversations (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('direct','group')),
  title text check (length(title) <= 120),
  direct_key text unique,
  created_by uuid not null references users(id),
  created_at timestamptz not null default now(),
  last_message_at timestamptz
);
create table conversation_members (
  conversation_id uuid not null references conversations(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  role text not null default 'member' check (role in ('owner','member')),
  joined_at timestamptz not null default now(),
  last_read_at timestamptz,
  left_at timestamptz,
  primary key (conversation_id, user_id)
);
create or replace function app.in_conversation(c uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from conversation_members where conversation_id = c and user_id = app.uid() and left_at is null) $$;
create table messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references conversations(id) on delete cascade,
  sender_id uuid not null references users(id),
  body_enc text not null,
  attachment_asset_id uuid references media_assets(id) on delete set null,
  created_at timestamptz not null default now(),
  edited_at timestamptz,
  deleted_at timestamptz
);
create index messages_conv on messages(conversation_id, created_at desc);

-- Moderation: reports, actions and appeals
create table moderation_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references users(id),
  target_type text not null check (target_type in ('post','comment','user','business','listing','event','message','page','sponsor_ad','testimonial')),
  target_id uuid not null,
  reason text not null check (reason in ('spam','harassment','hate','violence','impersonation','fraud','phishing','unlawful_product','deceptive_financial',
    'intellectual_property','privacy','sexual_content','misinformation','other')),
  detail text check (length(detail) <= 3000),
  status text not null default 'open' check (status in ('open','investigating','actioned','dismissed')),
  assigned_to uuid references users(id),
  resolution text,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  unique (reporter_id, target_type, target_id)
);
create index reports_open on moderation_reports(status, created_at) where status in ('open','investigating');

create table moderation_actions (
  id uuid primary key default gen_random_uuid(),
  report_id uuid references moderation_reports(id),
  actor_id uuid not null references users(id),
  target_type text not null,
  target_id uuid not null,
  affected_user_id uuid references users(id),
  action text not null check (action in ('remove','restore','warn','suspend_user','suspend_business','dmca_takedown','dmca_restore','dismiss')),
  reason text not null,
  created_at timestamptz not null default now()
);
create table moderation_appeals (
  id uuid primary key default gen_random_uuid(),
  action_id uuid not null references moderation_actions(id),
  user_id uuid not null references users(id),
  statement text not null check (length(statement) between 10 and 3000),
  status text not null default 'open' check (status in ('open','upheld','reversed')),
  decided_by uuid references users(id),
  decided_at timestamptz,
  decision_note text,
  created_at timestamptz not null default now(),
  unique (action_id, user_id)
);

-- Copyright notices and counter notices under 17 U.S.C. 512(c)(3) and 512(g)(3).
create table dmca_notices (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('notice','counter_notice')),
  related_notice_id uuid references dmca_notices(id),
  claimant_name text not null, claimant_email citext not null, claimant_address text not null, claimant_phone text,
  work_description text not null,
  target_type text not null, target_id uuid not null,
  statement_good_faith boolean not null,
  statement_accuracy boolean not null,
  signature text not null,
  status text not null default 'received' check (status in ('received','incomplete','actioned','rejected','restored')),
  handled_by uuid references users(id),
  handled_at timestamptz,
  created_at timestamptz not null default now(),
  check (statement_good_faith and statement_accuracy)
);
alter table dmca_notices enable row level security;
create policy dmca_insert on dmca_notices for insert with check (true);
create policy dmca_read on dmca_notices for select using (app.has_perm('reports.manage'));
create policy dmca_update on dmca_notices for update using (app.has_perm('reports.manage'));

-- Row level security
alter table posts enable row level security;
create policy posts_read on posts for select using (
  author_user_id = app.uid() or app.has_perm('content.moderate') or
  (status = 'published' and (visibility = 'public' or app.active_member()) and not app.blocked_between(app.uid(), author_user_id)
    and (visibility = 'members' or not app.control('publishing.public_paused'))));
create policy posts_insert on posts for insert with check (author_user_id = app.uid() and app.active_member() and (business_id is null or app.in_biz(business_id)));
create policy posts_update on posts for update using (author_user_id = app.uid() or (business_id is not null and app.biz_manage(business_id)) or app.has_perm('content.moderate'));

alter table post_media enable row level security;
create policy pm_read on post_media for select using (exists (select 1 from posts p where p.id = post_id));
create policy pm_write on post_media for all using (exists (select 1 from posts p where p.id = post_id and p.author_user_id = app.uid()))
  with check (exists (select 1 from posts p where p.id = post_id and p.author_user_id = app.uid()));
alter table post_hashtags enable row level security;
create policy ph_read on post_hashtags for select using (exists (select 1 from posts p where p.id = post_id));
create policy ph_write on post_hashtags for all using (exists (select 1 from posts p where p.id = post_id and p.author_user_id = app.uid()))
  with check (exists (select 1 from posts p where p.id = post_id and p.author_user_id = app.uid()));
alter table post_mentions enable row level security;
create policy pmn_read on post_mentions for select using (exists (select 1 from posts p where p.id = post_id));
create policy pmn_write on post_mentions for all using (exists (select 1 from posts p where p.id = post_id and p.author_user_id = app.uid()))
  with check (exists (select 1 from posts p where p.id = post_id and p.author_user_id = app.uid()));
alter table poll_options enable row level security;
create policy po_read on poll_options for select using (exists (select 1 from posts p where p.id = post_id));
create policy po_write on poll_options for all using (exists (select 1 from posts p where p.id = post_id and p.author_user_id = app.uid()))
  with check (exists (select 1 from posts p where p.id = post_id and p.author_user_id = app.uid()));
alter table poll_votes enable row level security;
create policy pv_read on poll_votes for select using (user_id = app.uid() or exists (select 1 from posts p where p.id = post_id and p.author_user_id = app.uid()));
create policy pv_write on poll_votes for insert with check (user_id = app.uid() and app.active_member() and exists (select 1 from posts p where p.id = post_id and p.status = 'published'));
alter table post_stats enable row level security;
create policy ps_read on post_stats for select using (exists (select 1 from posts p where p.id = post_id));

alter table reactions enable row level security;
create policy r_read on reactions for select using (exists (select 1 from posts p where p.id = post_id));
create policy r_write on reactions for insert with check (user_id = app.uid() and app.active_member() and exists (select 1 from posts p where p.id = post_id and p.status = 'published'));
create policy r_update on reactions for update using (user_id = app.uid());
create policy r_delete on reactions for delete using (user_id = app.uid());

alter table comments enable row level security;
create policy cm_read on comments for select using (exists (select 1 from posts p where p.id = post_id) and (status = 'published' or author_user_id = app.uid() or app.has_perm('content.moderate'))
  and not app.blocked_between(app.uid(), author_user_id));
create policy cm_insert on comments for insert with check (author_user_id = app.uid() and app.active_member() and exists (select 1 from posts p where p.id = post_id and p.status = 'published'
  and not app.blocked_between(app.uid(), p.author_user_id)));
create policy cm_update on comments for update using (author_user_id = app.uid() or app.has_perm('content.moderate'));

alter table saved_posts enable row level security;
create policy sp on saved_posts using (user_id = app.uid()) with check (user_id = app.uid() and exists (select 1 from posts p where p.id = post_id));
alter table follows enable row level security;
create policy f_read on follows for select using (true);
create policy f_write on follows for insert with check (follower_id = app.uid() and app.active_member());
create policy f_delete on follows for delete using (follower_id = app.uid());
alter table blocks enable row level security;
create policy b_self on blocks using (user_id = app.uid()) with check (user_id = app.uid());
alter table mutes enable row level security;
create policy m_self on mutes using (user_id = app.uid()) with check (user_id = app.uid());

alter table conversations enable row level security;
create policy cv_read on conversations for select using (app.in_conversation(id) or created_by = app.uid());
create policy cv_insert on conversations for insert with check (created_by = app.uid() and app.active_member());
create policy cv_update on conversations for update using (app.in_conversation(id));
alter table conversation_members enable row level security;
create policy cvm_read on conversation_members for select using (app.in_conversation(conversation_id) or user_id = app.uid());
create policy cvm_write on conversation_members for insert with check (exists (select 1 from conversations c where c.id = conversation_id and c.created_by = app.uid()) or app.in_conversation(conversation_id));
create policy cvm_update on conversation_members for update using (user_id = app.uid() or exists (select 1 from conversation_members o where o.conversation_id = conversation_members.conversation_id and o.user_id = app.uid() and o.role = 'owner'));
alter table messages enable row level security;
create policy msg_read on messages for select using (app.in_conversation(conversation_id));
create policy msg_insert on messages for insert with check (sender_id = app.uid() and app.in_conversation(conversation_id) and app.active_member());
create policy msg_update on messages for update using (sender_id = app.uid());

alter table moderation_reports enable row level security;
create policy mr_insert on moderation_reports for insert with check (reporter_id = app.uid());
create policy mr_read on moderation_reports for select using (reporter_id = app.uid() or app.has_perm('reports.manage'));
create policy mr_update on moderation_reports for update using (app.has_perm('reports.manage'));
alter table moderation_actions enable row level security;
create policy ma_read on moderation_actions for select using (affected_user_id = app.uid() or app.has_perm('reports.manage'));
create policy ma_insert on moderation_actions for insert with check (actor_id = app.uid() and (app.has_perm('content.moderate') or app.has_perm('reports.manage')));
alter table moderation_appeals enable row level security;
create policy mapp_insert on moderation_appeals for insert with check (user_id = app.uid() and exists (select 1 from moderation_actions a where a.id = action_id and a.affected_user_id = app.uid()));
create policy mapp_read on moderation_appeals for select using (user_id = app.uid() or app.has_perm('reports.manage'));
create policy mapp_update on moderation_appeals for update using (app.has_perm('reports.manage'));

select app.grant_runtime();
