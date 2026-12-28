begin;
-- One row per appeal: source events determine timestamps, not updated_at.
create or replace view torrent_data.appeal_lifecycle as
select a.code,a.category,a.direction,a.faculty,a.priority,a.status,a.anonymous,a.created_at,a.due_date,
  r.first_reply_at,
  case when a.status in ('resolved','rejected') and s.status=a.status then s.occurred_at end as closed_at,
  extract(epoch from (r.first_reply_at-a.created_at))/3600.0 as first_response_hours,
  case when a.status in ('resolved','rejected') and s.status=a.status
    then extract(epoch from(s.occurred_at-a.created_at))/3600.0 end as resolution_hours
from torrent_data.appeals a
left join lateral (
  select min(occurred_at) as first_reply_at from torrent_data.appeal_events
  where code=a.code and event_type='reply' and occurred_at>=a.created_at
) r on true
left join lateral (
  select occurred_at,status from torrent_data.appeal_events
  where code=a.code and event_type='status' and occurred_at>=a.created_at
  order by occurred_at desc,event_id desc limit 1
) s on true;

create or replace view torrent_data.monthly_performance as
select date_trunc('month',created_at at time zone 'Asia/Baku')::date as month,
  category,direction,count(*) as total,
  count(*) filter(where status='resolved') as resolved,
  count(*) filter(where status in ('new','in_review','forwarded')) as open,
  count(first_response_hours) as response_sample_size,
  round(avg(first_response_hours)::numeric,2) as avg_first_response_hours,
  percentile_cont(0.5) within group(order by first_response_hours) as median_first_response_hours,
  count(resolution_hours) as resolution_sample_size,
  percentile_cont(0.5) within group(order by resolution_hours) as median_resolution_hours,
  count(*) filter(where closed_at is not null and due_date is not null) as sla_denominator,
  count(*) filter(where closed_at is not null and (closed_at at time zone 'Asia/Baku')::date<=due_date) as sla_met
from torrent_data.appeal_lifecycle
group by 1,2,3;

revoke all on torrent_data.appeal_lifecycle,torrent_data.monthly_performance from public,anon,authenticated;
commit;
