drop table if exists match_searches;
drop policy if exists res_u on resources;
alter table resources drop column if exists source_name, drop column if exists owner_user_id, drop column if exists usage_rights,
  drop column if exists version, drop column if exists review_on, drop column if exists updated_at;
drop index if exists posts_category;
alter table posts drop column if exists category_id;
drop trigger if exists associations_seed_post_categories on associations;
drop function if exists app.seed_post_categories_trg();
drop function if exists app.seed_post_categories(uuid);
drop table if exists post_categories;
