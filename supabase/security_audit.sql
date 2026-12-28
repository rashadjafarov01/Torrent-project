-- READ-ONLY inspection; run as database administrator in staging/production.
-- The existing static app's legacy Storage policies are deliberately NOT changed here.
-- Broad access flags are findings, not evidence of real-world exploitation.
select schemaname,tablename,policyname,roles,cmd,qual,with_check
from pg_policies
where (schemaname='storage' and tablename='objects')
   or (schemaname='public' and tablename in ('profiles','user_appeals'))
   or schemaname='torrent_data'
order by schemaname,tablename,policyname;

select table_schema,table_name,grantee,privilege_type
from information_schema.role_table_grants
where table_schema='torrent_data' and grantee in ('anon','authenticated','PUBLIC')
order by table_name,grantee,privilege_type;
