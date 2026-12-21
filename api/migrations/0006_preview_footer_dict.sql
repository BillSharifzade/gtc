-- The live preview also shows drafts of the footer and of the interface texts.
alter table previews drop constraint previews_kind_check;
alter table previews add constraint previews_kind_check check (kind in ('design', 'texts', 'footer', 'dict', 'page', 'news', 'course'));
