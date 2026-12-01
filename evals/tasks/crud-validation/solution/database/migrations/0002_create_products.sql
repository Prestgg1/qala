create table products (
  id uuid primary key default gen_random_uuid(),
  sku text not null unique,
  name text not null,
  price_cents integer not null,
  in_stock boolean not null default true,
  created_at timestamptz not null default now()
);

-- migrate:down
drop table products;
