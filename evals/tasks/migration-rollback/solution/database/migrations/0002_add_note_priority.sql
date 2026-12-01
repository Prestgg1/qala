alter table notes add column priority integer not null default 0 check (priority between 0 and 5);

-- migrate:down
alter table notes drop column priority;
