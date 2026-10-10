-- Run this once in Supabase: SQL Editor -> New query -> paste -> Run

create table if not exists payments (
  id uuid primary key default gen_random_uuid(),
  amount int not null default 0,        -- always 0 (mock payment)
  used boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists jobs (
  id uuid primary key default gen_random_uuid(),
  status text not null default 'queued', -- queued | printing | done | error
  message text not null default 'Waiting for the printer…',
  file_path text not null,
  orig_name text,
  kind text,                              -- image | doc
  options jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists jobs_status_idx on jobs (status, created_at);

create table if not exists agent (
  id int primary key,
  last_seen timestamptz not null default now()
);
insert into agent (id) values (1) on conflict do nothing;

-- Lock the tables: only the server/agent (service key) can touch them.
alter table payments enable row level security;
alter table jobs enable row level security;
alter table agent enable row level security;

-- Private storage bucket for uploads (25 MB max per file)
insert into storage.buckets (id, name, public, file_size_limit)
values ('uploads', 'uploads', false, 26214400)
on conflict (id) do nothing;

grant all on payments, jobs, agent to service_role;