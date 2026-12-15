delete from notification_event_defaults where event_key in ('board.motion','award.update','credential.update','policy.update','groupbuy.update','ad.update');
drop table if exists association_ledger, association_fee_basis, ad_clicks, ad_placements, group_buy_interest, group_buys, group_buy_offers cascade;
drop table if exists policy_follows, policy_items, credentials, award_conflicts, award_nominations, recognition_awards, committee_records, committee_members, committees cascade;
drop table if exists motion_roll_votes, motion_ballots, motion_participation, motions, board_meetings, board_seats cascade;
drop function if exists app.policy_followers(text[]), app.motion_tally(uuid), app.committee_member(uuid), app.board_ok(), app.on_board();
update admin_roles set permissions = array_remove(permissions, 'finance.record') where key = 'finance_admin';
update admin_roles set permissions = array_remove(permissions, 'ads.manage') where key = 'sponsor_manager';
delete from admin_roles r where key in ('board_secretary','programs_admin') and not exists (select 1 from admin_role_assignments a where a.role_id = r.id);
