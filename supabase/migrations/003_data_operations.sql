-- Private server-side operations. Not callable from browser roles.
begin;
create table if not exists torrent_data.audit_events (
  id bigint generated always as identity primary key,
  recorded_at timestamptz not null default clock_timestamp(),
  actor name not null default current_user,
  action text not null check(action in ('INSERT','UPDATE','DELETE')),
  appeal_code text not null,
  old_status text,
  new_status text
);
alter table torrent_data.audit_events enable row level security;
revoke all on torrent_data.audit_events from public,anon,authenticated;

create or replace function torrent_data.audit_appeal_change() returns trigger
language plpgsql set search_path=pg_catalog,torrent_data as $$
begin
  if TG_OP='INSERT' then
    insert into torrent_data.audit_events(action,appeal_code,new_status) values(TG_OP,new.code,new.status);
  elsif TG_OP='UPDATE' then
    insert into torrent_data.audit_events(action,appeal_code,old_status,new_status) values(TG_OP,new.code,old.status,new.status);
  else
    insert into torrent_data.audit_events(action,appeal_code,old_status) values(TG_OP,old.code,old.status);
  end if;
  return null;
end $$;
drop trigger if exists audit_appeal_change on torrent_data.appeals;
create trigger audit_appeal_change after insert or update or delete on torrent_data.appeals
for each row execute function torrent_data.audit_appeal_change();

-- Keyset pagination, consistent ordering even under concurrent insertion.
create or replace function torrent_data.appeal_page(
  p_status text default null,p_category text default null,p_before timestamptz default null,
  p_before_code text default null,p_limit integer default 50)
returns setof torrent_data.appeals language sql stable set search_path=pg_catalog,torrent_data as $$
  select a.* from torrent_data.appeals a
  where (p_status is null or a.status=p_status)
    and (p_category is null or a.category=p_category)
    and (p_before is null or (a.created_at,a.code)<(p_before,coalesce(p_before_code,'')))
  order by a.created_at desc,a.code desc limit least(200,greatest(1,coalesce(p_limit,50)))
$$;

-- Optimistic version check plus an atomic status/history write.
create or replace function torrent_data.transition_status(
  p_code text,p_expected_updated_at timestamptz,p_status text,p_event_id text,p_actor text,p_message text default null)
returns torrent_data.appeals language plpgsql set search_path=pg_catalog,torrent_data as $$
declare row_out torrent_data.appeals; event_time timestamptz := clock_timestamp();
begin
  update torrent_data.appeals set status=p_status,updated_at=greatest(event_time,updated_at+interval '1 microsecond')
  where code=p_code and updated_at=p_expected_updated_at
  returning * into row_out;
  if not found then raise exception 'Appeal not found or changed concurrently' using errcode='40001'; end if;
  insert into torrent_data.appeal_events(code,event_id,occurred_at,event_type,status,actor,message)
    values(p_code,p_event_id,row_out.updated_at,'status',p_status,p_actor,p_message);
  return row_out;
end $$;

revoke execute on all functions in schema torrent_data from public,anon,authenticated;
alter default privileges in schema torrent_data revoke execute on functions from public,anon,authenticated;
commit;
