drop table if exists grant_package_files, grant_package_exports, grant_change_log;
alter table grant_projects drop column if exists submission_route, drop column if exists final_owner, drop column if exists deadline_updated_at;
alter table grant_stage_history drop constraint if exists grant_stage_history_action_check;
alter table grant_stage_history add constraint grant_stage_history_action_check check (action in ('written','approved','unapproved','item_cleared'));
alter table grant_stages drop constraint if exists grant_stages_decision_check;
update grant_stages set decision = 'ready' where decision <> 'blocked';
alter table grant_stages alter column decision set default 'ready';
alter table grant_stages add constraint grant_stages_decision_check check (decision in ('ready','blocked'));
