-- An office may have a second phone and a short note («совместно с …», opening hours).
alter table offices add column phone2 text not null default '';
alter table offices add column note jsonb not null default '{"ru": ""}';
