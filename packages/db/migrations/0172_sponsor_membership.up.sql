-- RR-223 (Steven, 19 December 2026 12:06 UTC, "Sponsorship includes membership"): every sponsor package includes a paid membership for the
-- sponsor's business. When the office activates a paid agreement for a business without an active membership, the membership becomes
-- active and is tied to that agreement through its end date; it ends with the agreement unless dues were paid past that day.
alter table memberships add column sponsor_agreement_id uuid references sponsor_agreements(id) on delete set null;
create index memberships_sponsor_agreement on memberships (sponsor_agreement_id) where sponsor_agreement_id is not null;

create function app.sponsor_cover_membership(aid uuid, actor uuid) returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare g sponsor_agreements; m memberships; pend uuid; owner_id uuid;
begin
  if not app.has_perm('sponsors.manage') then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into g from sponsor_agreements where id = aid and association_id = app.cur_assoc() and status = 'active';
  if not found then return 'not_active'; end if;
  select * into m from memberships where business_id = g.business_id for update;
  if found and m.status = 'active' and m.sponsor_agreement_id is null then return 'own_membership'; end if;
  select id into pend from membership_applications where business_id = g.business_id and status in ('submitted','under_review') order by submitted_at desc limit 1 for update;
  if pend is not null then
    update membership_applications set status = 'approved', reviewed_by = actor, reviewed_at = now(), decision_note = 'Approved with the sponsorship agreement',
      pay_outside_note = 'Dues are included in the sponsorship package' where id = pend;
  elsif not exists (select 1 from membership_applications where business_id = g.business_id and status = 'approved') then
    select user_id into owner_id from business_members where business_id = g.business_id and role = 'owner' and status = 'active' order by added_at limit 1;
    insert into membership_applications(association_id, business_id, applicant_user_id, status, reviewed_by, reviewed_at, decision_note, pay_outside_note)
      values (g.association_id, g.business_id, coalesce(owner_id, actor), 'approved', actor, now(), 'Approved with the sponsorship agreement', 'Dues are included in the sponsorship package');
  end if;
  insert into memberships(association_id, business_id, status, paid_through, current_period_end, started_at, sponsor_agreement_id)
    values (g.association_id, g.business_id, 'active', g.ends_on, (g.ends_on + 1)::timestamptz, now(), g.id)
    on conflict (business_id) do update set status = 'active', paid_through = greatest(coalesce(memberships.paid_through, excluded.paid_through), excluded.paid_through),
      current_period_end = excluded.current_period_end, started_at = coalesce(memberships.started_at, now()), canceled_at = null, cancel_at_period_end = false,
      grace_until = null, sponsor_agreement_id = g.id;
  return 'covered';
end $$;

create function app.sponsor_uncover_membership(aid uuid) returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare g sponsor_agreements; m memberships; today date := (now() at time zone 'America/Chicago')::date;
begin
  select * into g from sponsor_agreements where id = aid and status in ('ended','canceled');
  if not found then return 'not_ended'; end if;
  select * into m from memberships where sponsor_agreement_id = aid for update;
  if not found then return 'none'; end if;
  -- Dues paid separately past today keep the membership; otherwise it ends with the sponsorship.
  if m.stripe_subscription_id is not null and m.paid_through > today then
    update memberships set sponsor_agreement_id = null where id = m.id; return 'kept';
  end if;
  update memberships set status = 'expired', sponsor_agreement_id = null where id = m.id;
  return 'expired';
end $$;
revoke all on function app.sponsor_cover_membership(uuid, uuid), app.sponsor_uncover_membership(uuid) from public;
select app.grant_runtime();
