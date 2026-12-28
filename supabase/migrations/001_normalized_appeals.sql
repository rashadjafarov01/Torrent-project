-- Stage only: applies to a separate private schema, does not change production Storage.
-- Run with a migration owner; never grant browser clients access to this schema.
begin;
create schema if not exists torrent_data;
revoke all on schema torrent_data from public, anon, authenticated;

create table if not exists torrent_data.appeals (
  code text primary key check (code ~ '^BDU-[0-9]{4}-[A-Z2-9]{6}$'),
  category text not null check (length(category) between 1 and 100),
  status text not null check (status in ('new','in_review','forwarded','resolved','rejected')),
  priority text not null check (priority in ('normal','high','critical')),
  anonymous boolean not null,
  faculty text,
  direction text,
  study_level text,
  created_at timestamptz not null,
  updated_at timestamptz not null check (updated_at >= created_at),
  due_date date,
  source_digest text not null check (source_digest ~ '^[0-9a-f]{64}$'),
  source_imported_at timestamptz not null default now()
);
create table if not exists torrent_data.appeal_content (
  code text primary key references torrent_data.appeals(code) on delete cascade,
  subject text not null,
  description text not null,
  full_name text,
  email text,
  phone text,
  student_id text
);
create table if not exists torrent_data.appeal_events (
  code text not null references torrent_data.appeals(code) on delete cascade,
  event_id text not null,
  occurred_at timestamptz not null,
  event_type text not null,
  status text check (status is null or status in ('new','in_review','forwarded','resolved','rejected')),
  actor text,
  message text,
  primary key(code,event_id)
);
create table if not exists torrent_data.appeal_attachments (
  code text not null references torrent_data.appeals(code) on delete cascade,
  object_path text not null,
  filename text,
  mime_type text,
  byte_size bigint check (byte_size is null or byte_size >= 0),
  uploaded_at timestamptz,
  primary key(code,object_path)
);
create index if not exists appeals_created_idx on torrent_data.appeals(created_at desc,code);
create index if not exists appeals_status_created_idx on torrent_data.appeals(status,created_at desc);
create index if not exists appeals_category_created_idx on torrent_data.appeals(category,created_at desc);
create index if not exists appeals_direction_created_idx on torrent_data.appeals(direction,created_at desc);
create index if not exists appeals_due_idx on torrent_data.appeals(due_date) where status not in ('resolved','rejected');
create index if not exists appeal_events_timing_idx on torrent_data.appeal_events(code,event_type,occurred_at);
create index if not exists appeal_content_email_idx on torrent_data.appeal_content(lower(email)) where email is not null;
-- No browser role may read/write any of the imported private records.
alter table torrent_data.appeals enable row level security;
alter table torrent_data.appeal_content enable row level security;
alter table torrent_data.appeal_events enable row level security;
alter table torrent_data.appeal_attachments enable row level security;
revoke all on all tables in schema torrent_data from public, anon, authenticated;
alter default privileges in schema torrent_data revoke all on tables from public, anon, authenticated;
commit;
