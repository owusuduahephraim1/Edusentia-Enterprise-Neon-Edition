-- One read-only statement against the platform database. No tenant sessions.
select json_build_object(
  'project', current_setting('neon.project_id', true),
  'branch', current_setting('neon.branch_id', true),
  'master', current_database(),
  'checkedAt', statement_timestamp(),
  'templateLocked', exists(select 1 from pg_catalog.pg_database where datname='edusentia_tenant_template' and not datallowconn),
  'registered', count(*),
  'distinctDatabases', count(distinct c.database_name),
  'verifiedTargets', count(*) filter(where c.database_state='isolated_ready'
      and c.database_name ~ '^[a-zA-Z0-9_-]+$'
      and c.database_name not in ('edusentia','edusentia_tenant_template','postgres','neondb')
      and c.created_at is not null and d.oid is not null and not d.datistemplate),
  'latestRegistration', max(greatest(c.created_at,c.activated_at))
)
from platform.tenant_control c
left join pg_catalog.pg_database d on d.datname=c.database_name;
