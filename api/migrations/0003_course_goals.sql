-- Two more lists on a course page, as the centre's courses have always been described:
-- «Этот курс поможет» (goals) and «Вы научитесь» (outcomes). Both are {"ru": [...], "en": [...]}.
alter table courses
  add column goals    jsonb not null default '{"ru": []}',
  add column outcomes jsonb not null default '{"ru": []}';
