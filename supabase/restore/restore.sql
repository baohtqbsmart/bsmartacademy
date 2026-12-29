-- =============================================================================
-- Puts a downloaded backup (/admin/backup, bsmart-….json.gz) back.
-- NOT a migration: it replaces ALL data of the target database.
--
--   1. Create a new Supabase project and apply supabase/migrations (not seed.sql).
--   2. psql "<connection string>" -v ON_ERROR_STOP=1 -v file=backup.json.gz -f supabase/restore/restore.sql
--   3. Accounts come back without passwords: reset them at /admin/student-accounts
--      and with "Forgot password".
--
-- It refuses a database that already has students. To overwrite one on purpose,
-- first download a fresh backup, then add -v replace=true.
-- Pictures and uploaded files live in Storage and are not part of the backup.
-- =============================================================================

create or replace function pg_temp.restore_data_backup(backup jsonb, replace_existing boolean default false)
returns bigint
language plpgsql
as $$
declare
  tbl text;
  table_rows jsonb;
  cols text;
  seq record;
  restored bigint := 0;
  inserted bigint;
begin
  if backup ->> 'format' is distinct from 'bsmart-backup' or (backup ->> 'version')::int <> 1 then
    raise exception 'This is not a Bsmart backup';
  end if;
  if not replace_existing and exists (select 1 from public.students) then
    raise exception 'The database already has students';
  end if;

  -- The copy is consistent, so triggers and foreign keys stay off while it loads. Supabase lets
  -- "postgres" switch them off only with a plain SET, so the caller does it (see the end).
  if current_setting('session_replication_role') <> 'replica' then
    raise exception 'Run "set local session_replication_role = replica" first';
  end if;

  for tbl in select jsonb_object_keys(backup -> 'tables') loop
    if to_regclass(format('public.%I', tbl)) is null then
      raise exception 'Table % is missing: apply all migrations first', tbl;
    end if;
    execute format('delete from public.%I', tbl);
  end loop;

  for tbl, table_rows in select key, value from jsonb_each(backup -> 'tables') loop
    continue when jsonb_array_length(table_rows) = 0;
    -- Generated columns are computed again; columns newer than the backup keep their defaults.
    select string_agg(quote_ident(a.attname), ', ' order by a.attnum) into cols
    from pg_catalog.pg_attribute a
    where a.attrelid = format('public.%I', tbl)::regclass and a.attnum > 0
      and not a.attisdropped and a.attgenerated = '' and (table_rows -> 0) ? a.attname::text;
    execute format(
      'insert into public.%1$I (%2$s) overriding system value select %2$s from jsonb_populate_recordset(null::public.%1$I, $1)',
      tbl, cols) using table_rows;
    get diagnostics inserted = row_count;
    restored := restored + inserted;
  end loop;

  insert into auth.users (
    instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
    created_at, updated_at, confirmation_token, recovery_token, email_change, email_change_token_new)
  select '00000000-0000-0000-0000-000000000000', (a ->> 'id')::uuid, 'authenticated', 'authenticated', a ->> 'email', now(),
         a -> 'app_metadata', a -> 'user_metadata', (a ->> 'created_at')::timestamptz, now(), '', '', '', ''
  from jsonb_array_elements(backup -> 'accounts') a
  on conflict (id) do nothing;

  insert into auth.identities (provider_id, user_id, identity_data, provider, created_at, updated_at)
  select a ->> 'id', (a ->> 'id')::uuid,
         jsonb_build_object('sub', a ->> 'id', 'email', a ->> 'email', 'email_verified', true), 'email', now(), now()
  from jsonb_array_elements(backup -> 'accounts') a
  on conflict do nothing;

  for seq in select key, value from jsonb_each_text(backup -> 'sequences') loop
    if to_regclass(format('public.%I', seq.key)) is not null then
      perform setval(format('public.%I', seq.key)::regclass, seq.value::bigint);
    end if;
  end loop;

  return restored;
end;
$$;

-- psql only from here on (the test suite stops reading at this line).
\if :{?replace}
\else
  \set replace false
\endif
\set content `gunzip -c :'file'`
begin;
set local session_replication_role = replica;
select pg_temp.restore_data_backup(:'content'::jsonb, :'replace'::boolean) as rows_restored;
commit;
