delete from notification_event_defaults where event_key = 'post.answer';
drop index if exists posts_questions;
alter table posts drop constraint posts_answer_question;
alter table posts drop column answered_at;
alter table posts drop column answer_comment_id;
alter table posts drop constraint posts_kind_check;
alter table posts add constraint posts_kind_check check (kind in ('announcement','text','photo','video','product_demo','success_story','promotion','education','opportunity',
  'collaboration','referral_request','job','community','poll','event','intro_video','spotlight','repost')) not valid;
