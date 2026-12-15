drop policy if exists li_public on library_items;
alter table library_items drop constraint if exists library_public_needs_approval;
alter table library_items drop column if exists public_at;
