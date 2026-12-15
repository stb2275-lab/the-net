drop table if exists prohibited_terms, saved_listings, collection_items, collections, listing_variants, listing_media, listings,
  story_interviews, testimonials, story_media, story_sections, business_pages, media_upload_parts cascade;
alter table users drop constraint if exists users_avatar_fk;
alter table businesses drop constraint if exists businesses_logo_fk;
drop table if exists media_assets cascade;
