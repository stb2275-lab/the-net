-- RR-142 (C21-0029; matching member app R-140): questions and answers in the feed. A Question is a post kind; answers are top-level comments;
-- the member who asked can mark one answer from another member as the answer, move the mark or take it off. A hidden or removed answer never counts.
alter table posts drop constraint posts_kind_check;
alter table posts add constraint posts_kind_check check (kind in ('announcement','text','photo','video','product_demo','success_story','promotion','education','opportunity',
  'collaboration','referral_request','job','community','poll','event','intro_video','spotlight','repost','question'));
alter table posts add column answer_comment_id uuid references comments(id) on delete set null;
alter table posts add column answered_at timestamptz;
alter table posts add constraint posts_answer_question check (answer_comment_id is null or kind = 'question');
create index posts_questions on posts(published_at desc) where kind = 'question';

insert into notification_event_defaults values ('post.answer', 'immediate', 'off', 'off', 'off') on conflict do nothing;

select app.grant_runtime();
