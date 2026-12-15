delete from notification_event_defaults where event_key in ('classroom.update','mentorship.request','level.up');
drop trigger if exists associations_seed_points on associations;
drop table if exists mentor_profiles, mentor_notes, mentorships, level_thresholds, point_ledger, point_rules, certificates, lesson_progress, quiz_questions, course_lessons, course_modules, courses;
drop function if exists app.award_points(uuid, text, text), app.seed_points(), app.course_editor(uuid), app.course_visible(uuid), app.mentor_load(uuid), app.certificate_lookup(text);
drop sequence if exists certificate_no_seq;
