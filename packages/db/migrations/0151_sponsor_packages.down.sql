delete from notification_event_defaults where event_key = 'sponsor.inquiry';
create or replace function app.sponsor_renewal_days() returns int language sql stable security definer set search_path = public as $$
  select coalesce((select first_days from sponsor_renewal_settings where association_id = app.cur_assoc()), 60) $$;
alter table sponsor_renewal_settings alter column first_days set default 60, alter column second_days set default 0;
drop table if exists sponsor_inquiries;
drop function if exists app.sponsor_network_facts();
drop function if exists app.sponsor_package_spots();
drop trigger if exists sponsor_package_rules on sponsor_agreements;
drop function if exists app.sponsor_package_rules();
alter table sponsor_tiers drop column kind, drop column fits, drop column active_limit, drop column category_exclusive, drop column placements,
  drop column intros_per_quarter, drop column speaking_seats, drop column spotlight_interviews, drop column deliverables_template;
