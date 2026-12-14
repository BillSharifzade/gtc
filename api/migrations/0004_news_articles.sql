-- A fourth kind of publication: an article («Статья»), for the old site's blog posts.
alter table news drop constraint news_kind_check;
alter table news add constraint news_kind_check check (kind in ('event', 'report', 'vendor', 'announce', 'article'));
