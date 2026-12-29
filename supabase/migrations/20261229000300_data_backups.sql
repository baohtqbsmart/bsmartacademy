-- =============================================================================
-- Data backups
--
-- 1. Once a day the database keeps a full copy of the academy's data inside
--    itself (seven days): enough to undo a wrong deletion or edit.
-- 2. A super administrator downloads a copy to their own computer: enough to
--    rebuild the website if the whole project is lost
--    (supabase/restore/restore.sql).
--
-- Copies hold every table of "public" and the login names, but no passwords.
-- =============================================================================

insert into public.permissions (code, description) values
  ('data.backup', 'Download copies of all the academy''s data');
insert into public.role_permissions (role_code, permission_code, scope) values
  ('super_admin', 'data.backup', 'all');

-- In "private": the Data API never serves this schema, whatever the policies.
create table private.data_backups (
  id          bigint generated always as identity primary key,
  created_at  timestamptz not null default now(),
  row_count   bigint not null,
  content     jsonb not null
);
comment on table private.data_backups is 'Daily copies of all data, kept for seven days. Read only through download_data_backup().';
alter table private.data_backups enable row level security;
revoke all on private.data_backups from public, anon, authenticated;

/** Everything needed to rebuild the data, read in one statement-consistent pass. */
create or replace function private.build_data_backup()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  tbl text;
  table_rows jsonb;
  tables jsonb := '{}';
  total bigint := 0;
begin
  for tbl in
    select c.relname from pg_catalog.pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
    order by c.relname
  loop
    execute format('select coalesce(jsonb_agg(to_jsonb(t)), ''[]'') from public.%I t', tbl) into table_rows;
    tables := tables || jsonb_build_object(tbl, table_rows);
    total := total + jsonb_array_length(table_rows);
  end loop;

  return jsonb_build_object(
    'format', 'bsmart-backup',
    'version', 1,
    'created_at', now(),
    'row_count', total,
    'tables', tables,
    -- Login names only: a downloaded file must not carry password hashes.
    'accounts', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', u.id, 'email', u.email, 'user_metadata', u.raw_user_meta_data,
        'app_metadata', u.raw_app_meta_data, 'created_at', u.created_at)), '[]')
      from auth.users u
    ),
    'sequences', (
      select coalesce(jsonb_object_agg(s.sequencename, s.last_value), '{}')
      from pg_catalog.pg_sequences s
      where s.schemaname = 'public' and s.last_value is not null
    )
  );
end;
$$;

/** The daily job: add a copy, then drop copies older than seven days (never the newest). */
create or replace function private.take_data_backup()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  copy jsonb := private.build_data_backup();
begin
  insert into private.data_backups (row_count, content) values ((copy ->> 'row_count')::bigint, copy);
  delete from private.data_backups b
  where b.created_at < now() - interval '7 days'
    and b.id <> (select max(id) from private.data_backups);
end;
$$;

revoke all on function private.build_data_backup() from public, anon, authenticated;
revoke all on function private.take_data_backup() from public, anon, authenticated;

/** The copies kept in the database and when a copy last left it. */
create or replace function public.data_backup_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.has_permission('data.backup') then
    raise exception 'You do not have permission to do this' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'copies', (
      select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'created_at', b.created_at, 'row_count', b.row_count) order by b.id desc), '[]')
      from private.data_backups b
    ),
    'last_download', (select max(a.occurred_at) from public.audit_log a where a.action = 'backup.downloaded')
  );
end;
$$;

/** A kept copy, or the data as it is now when no copy is named. `for_restore` = the full file, not the Excel overview. */
create or replace function public.download_data_backup(backup_id bigint default null, for_restore boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  copy jsonb;
begin
  if not private.has_permission('data.backup') then
    raise exception 'You do not have permission to do this' using errcode = '42501';
  end if;
  if backup_id is null then
    copy := private.build_data_backup();
  else
    select b.content into copy from private.data_backups b where b.id = backup_id;
    if copy is null then
      raise exception 'Backup not found' using errcode = 'P0002';
    end if;
  end if;
  perform private.audit(
    case when for_restore then 'backup.downloaded' else 'backup.exported' end,
    'backup', backup_id::text, copy ->> 'created_at', jsonb_build_object('rows', copy -> 'row_count'));
  return copy;
end;
$$;

revoke all on function public.data_backup_status() from public, anon;
revoke all on function public.download_data_backup(bigint, boolean) from public, anon;
grant execute on function public.data_backup_status() to authenticated;
grant execute on function public.download_data_backup(bigint, boolean) to authenticated;

-- Every day at 02:00 in Vietnam. Test databases without pg_cron skip the schedule.
do $$
begin
  if exists (select 1 from pg_catalog.pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('daily-data-backup', '0 19 * * *', 'select private.take_data_backup()');
  end if;
end;
$$;

select private.take_data_backup();
