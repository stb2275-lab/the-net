-- RR-129 (S25-0393; matching member app R-129): the office's wording for Bring Three invitation messages. A blank field uses the standard
-- wording. The messages are filled in for each member and sent by the member from their own email, messages or social account; the
-- platform sends nothing.
create table invitation_templates (
  association_id uuid primary key default app.cur_assoc() references associations(id),
  email_subject text check (email_subject is null or char_length(email_subject) between 3 and 150),
  email_body text check (email_body is null or (char_length(email_body) between 10 and 4000 and position('{link}' in email_body) > 0)),
  text_body text check (text_body is null or (char_length(text_body) between 10 and 320 and position('{link}' in text_body) > 0)),
  social_body text check (social_body is null or (char_length(social_body) between 10 and 1000 and position('{link}' in social_body) > 0)),
  updated_by uuid references users(id),
  updated_at timestamptz not null default now()
);
alter table invitation_templates enable row level security;
create policy invt_r on invitation_templates for select using (association_id = app.cur_assoc());
create policy invt_w on invitation_templates for all using (association_id = app.cur_assoc() and app.has_perm('association.manage'))
  with check (association_id = app.cur_assoc() and app.has_perm('association.manage'));

select app.grant_runtime();
