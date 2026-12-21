-- «Скрыть с сайта» without deleting: a hidden row stays in the admin panel and comes back with one switch.
-- Courses (published), news and pages (status) and reviews (visible) already had their own switch.
alter table vendors add column hidden boolean not null default false;
alter table vendor_categories add column hidden boolean not null default false;
alter table directions add column hidden boolean not null default false;
alter table offices add column hidden boolean not null default false;
alter table course_sessions add column hidden boolean not null default false;

-- A course is on the site when it is published and neither its vendor nor its category is hidden.
create function course_public(c courses) returns boolean language sql stable as $$
  select c.published
    and not exists (select 1 from vendors v where v.id = c.vendor_id and v.hidden)
    and not exists (select 1 from vendor_categories k where k.id = c.category_id and k.hidden)
$$;

-- A course date is on the site when it is not hidden and its office is not hidden (online dates have no office).
create function session_public(s course_sessions) returns boolean language sql stable as $$
  select not s.hidden and not exists (select 1 from offices o where o.id = s.office_id and o.hidden)
$$;
