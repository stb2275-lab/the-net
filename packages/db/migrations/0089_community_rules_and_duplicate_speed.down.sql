drop index if exists users_phone_key;
drop index if exists users_email_canon;
drop index if exists businesses_site_key;
drop index if exists businesses_legal_key;
drop index if exists businesses_name_key;
drop trigger if exists discussion_guard on discussions;
drop function if exists app.discussion_guard();
drop policy if exists dr_i_comm on discussion_replies;
drop function if exists app.reply_allowed(uuid);
