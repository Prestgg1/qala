create table qala_jobs (
  id bigserial primary key,
  queue text not null default 'default',
  name text not null,
  payload jsonb not null default '{}',
  status text not null default 'pending' check (status in ('pending', 'running', 'completed', 'dead')),
  attempts integer not null default 0,
  max_attempts integer not null default 5,
  run_at timestamptz not null default now(),
  locked_at timestamptz,
  locked_by text,
  last_error text,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);

-- What workers claim: pending jobs of a queue whose time has come.
create index qala_jobs_claim on qala_jobs (queue, run_at, id) where status = 'pending';
-- Stuck-job recovery scans running jobs by lock age.
create index qala_jobs_running on qala_jobs (locked_at) where status = 'running';

-- migrate:down
drop table qala_jobs;
