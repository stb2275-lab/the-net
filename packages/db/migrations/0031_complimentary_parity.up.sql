-- Free membership matches the member app: the administrator chooses complete access or one of the membership types,
-- renewal reminders skip complimentary members, and the member returns to their own type and standing when the free period ends.
alter table memberships add column comp_full_access boolean not null default false;
alter table memberships add column comp_prior_plan_id uuid references membership_plans(id);
alter table memberships add column comp_prior_status text check (comp_prior_status in ('approved_unpaid','active','past_due','grace','canceled','expired'));
alter table memberships add column comp_prior_paid_through date;
alter table membership_comp_history add column full_access boolean;
alter table membership_comp_history add column plan_id uuid references membership_plans(id);

-- A complimentary member with complete access may use every product, like a member during a membership drive.
create or replace function app.can_use(feature text) returns boolean language sql stable security definer set search_path = public as $$
  select app.uid() is null or app.has_perm('members.read') or not app.active_member()
    or not coalesce((select s.tiers_enforced from membership_settings s where s.association_id = app.cur_assoc()), false)
    or app.drive_on()
    or exists (select 1 from business_members bm join memberships m on m.business_id = bm.business_id
      join businesses b on b.id = bm.business_id
      where bm.user_id = app.uid() and bm.status = 'active' and b.status = 'active' and b.association_id = app.cur_assoc()
        and m.status = 'active' and m.complimentary and m.comp_full_access)
    or exists (select 1 from business_members bm join memberships m on m.business_id = bm.business_id
      join businesses b on b.id = bm.business_id join plan_entitlements e on e.plan_id = m.plan_id
      where bm.user_id = app.uid() and bm.status = 'active' and b.status = 'active' and b.association_id = app.cur_assoc()
        and m.status in ('active','past_due','grace') and e.feature_key = feature) $$;

-- Memberships that should get a renewal reminder within the given number of days. Complimentary memberships never do.
-- Every renewal reminder must select its members through this function.
create or replace function app.renewal_due(days int) returns table(membership_id uuid, business_id uuid, paid_through date) language sql stable security definer set search_path = public as $$
  select m.id, m.business_id, m.paid_through from memberships m join associations a on a.id = m.association_id
  where m.association_id = app.cur_assoc() and not m.complimentary and m.status in ('active','past_due','grace') and m.paid_through is not null
    and m.paid_through <= (now() at time zone a.time_zone)::date + days $$;
select app.grant_runtime();
