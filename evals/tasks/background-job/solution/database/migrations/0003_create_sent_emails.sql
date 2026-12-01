create table sent_emails (
  id bigserial primary key,
  "to" text not null,
  subject text not null,
  attempt integer not null,
  created_at timestamptz not null default now()
);

-- migrate:down
drop table sent_emails;
