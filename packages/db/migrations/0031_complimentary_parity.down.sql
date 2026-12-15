drop function if exists app.renewal_due(int);
create or replace function app.can_use(feature text) returns boolean language sql stable security definer set search_path = public as $$
  select app.uid() is null or app.has_perm('members.read') or not app.active_member()
    or not coalesce((select s.tiers_enforced from membership_settings s where s.association_id = app.cur_assoc()), false)
    or app.drive_on()
    or exists (select 1 from business_members bm join memberships m on m.business_id = bm.business_id
      join businesses b on b.id = bm.business_id join plan_entitlements e on e.plan_id = m.plan_id
      where bm.user_id = app.uid() and bm.status = 'active' and b.status = 'active' and b.association_id = app.cur_assoc()
        and m.status in ('active','past_due','grace') and e.feature_key = feature) $$;
alter table membership_comp_history drop column if exists plan_id, drop column if exists full_access;
alter table memberships drop column if exists comp_prior_paid_through, drop column if exists comp_prior_status, drop column if exists comp_prior_plan_id, drop column if exists comp_full_access;
