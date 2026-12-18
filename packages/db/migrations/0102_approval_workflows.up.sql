-- RR-119 (PROMPT 18 S25-0611): configurable approval workflows. For each kind of approval the office sets how many different
-- administrators must approve before it takes effect: one (as before) or two. Each approval is recorded as a vote; the item is approved when
-- enough different administrators have approved it. Votes for an item are cleared once it is decided. Every change to a setting is audited.
create table approval_policies (
  association_id uuid not null default app.cur_assoc() references associations(id),
  kind text not null check (kind in ('membership_application', 'course', 'event')),
  approvals_required int not null default 1 check (approvals_required between 1 and 2),
  updated_by uuid references users(id),
  updated_at timestamptz not null default now(),
  primary key (association_id, kind)
);
create table approval_votes (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  kind text not null check (kind in ('membership_application', 'course', 'event')),
  target_id uuid not null,
  approver_user_id uuid not null references users(id),
  created_at timestamptz not null default now(),
  unique (kind, target_id, approver_user_id)
);
create index approval_votes_target on approval_votes(kind, target_id);
alter table approval_policies enable row level security;
alter table approval_votes enable row level security;
create policy assoc_scope on approval_policies as restrictive for all using (app.cur_assoc() is null or association_id = app.cur_assoc()) with check (association_id = app.cur_assoc());
create policy assoc_scope on approval_votes as restrictive for all using (app.cur_assoc() is null or association_id = app.cur_assoc()) with check (association_id = app.cur_assoc());
create policy apol_r on approval_policies for select using (app.is_admin());
create policy apol_w on approval_policies for insert with check (app.has_perm('association.manage'));
create policy apol_u on approval_policies for update using (app.has_perm('association.manage')) with check (app.has_perm('association.manage'));
create policy avote_r on approval_votes for select using (app.is_admin());
create policy avote_i on approval_votes for insert with check (approver_user_id = app.uid() and app.is_admin());
create policy avote_d on approval_votes for delete using (app.is_admin());

select app.grant_runtime();
