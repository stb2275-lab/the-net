drop table if exists grant_expenses, grant_award_events, grant_tasks, grant_evidence, grant_matrix, grant_rules, grant_acknowledgments;
alter table grant_stages drop column if exists source_ids, drop column if exists next_step;
alter table grant_sources drop column if exists signed, drop column if exists supersedes_id;
alter table grant_projects drop column if exists source_kind, drop column if exists notice_check_note, drop column if exists notice_checked_at, drop column if exists ai_policy_cite,
  drop column if exists ai_policy, drop column if exists vocabulary, drop column if exists sector_code, drop column if exists eligible_types, drop column if exists applicant_type;
