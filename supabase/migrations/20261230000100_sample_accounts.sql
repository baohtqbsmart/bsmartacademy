-- =============================================================================
-- Sample accounts
--
-- One sample student and one sample teacher with a class of their own, to try
-- or show the website. They can do everything their role can, but the academy
-- never sees them in its records: a restrictive policy on every table that
-- points to a person, class or course hides their rows from all other users,
-- so lists, counts, reports, pay and tax leave them out without knowing about
-- them. Triggers refuse tuition and pay for them.
--
-- A NEW TABLE with a reference to students, teachers, classes, courses or
-- profiles must call private.hide_sample_rows('table')
-- (tests/db/sample-accounts.test.ts checks this).
-- =============================================================================

-- Ids of the sample profiles, student, teacher, class and course.
create table public.sample_records (
  id   uuid primary key,
  kind text not null unique check (kind in ('student', 'teacher', 'class', 'course', 'student_account', 'teacher_account'))
);
comment on table public.sample_records is 'What belongs to the sample accounts. Read through private.sample_ids(); no direct access.';
alter table public.sample_records enable row level security;
revoke all on public.sample_records from anon, authenticated;

/** Ids to hide from the caller: all sample ids, or none when the caller is a sample account. */
create or replace function private.hidden_sample_ids()
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when exists (select 1 from public.sample_records r where r.id = (select auth.uid())) then '{}'::uuid[]
    else coalesce((select array_agg(r.id) from public.sample_records r), '{}'::uuid[])
  end
$$;
revoke all on function private.hidden_sample_ids() from public;
grant execute on function private.hidden_sample_ids() to anon, authenticated;

/** Adds (or renews) the policy on one table, for its own id and every column that points to a person, class or course. */
create or replace function private.hide_sample_rows(table_name text)
returns void
language plpgsql
set search_path = ''
as $$
declare
  target regclass := format('public.%I', table_name)::regclass;
  roots regclass[] := array['public.students', 'public.teachers', 'public.classes', 'public.courses', 'public.profiles']::regclass[];
  condition text;
begin
  select string_agg(format('coalesce(%I <> all ((select private.hidden_sample_ids())::uuid[]), true)', col), ' and ' order by col)
  into condition
  from (
    select a.attname as col
    from pg_catalog.pg_constraint c
    join pg_catalog.pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    where c.contype = 'f' and c.conrelid = target and c.confrelid = any (roots) and cardinality(c.conkey) = 1
    union
    select 'id' where target = any (roots)
  ) columns;
  execute format('drop policy if exists hide_sample_rows on %s', target);
  execute format(
    'create policy hide_sample_rows on %s as restrictive for all to anon, authenticated using (%s) with check (%s)',
    target, condition, condition);
end;
$$;
revoke all on function private.hide_sample_rows(text) from public, anon, authenticated;

-- Profiles stay visible: Users & roles must show every account that can sign in.
do $$
declare
  tbl text;
begin
  for tbl in
    select distinct t.relname from pg_catalog.pg_class t
    where t.relnamespace = 'public'::regnamespace and t.relkind = 'r' and t.relname <> 'profiles'
      and (t.relname in ('students', 'teachers', 'classes', 'courses') or exists (
        select 1 from pg_catalog.pg_constraint c
        where c.contype = 'f' and c.conrelid = t.oid
          and c.confrelid in ('public.students'::regclass, 'public.teachers'::regclass, 'public.classes'::regclass,
                              'public.courses'::regclass, 'public.profiles'::regclass)))
  loop
    perform private.hide_sample_rows(tbl);
  end loop;
end;
$$;

-- -----------------------------------------------------------------------------
-- No money, whoever asks
-- -----------------------------------------------------------------------------
create or replace function private.refuse_sample_money()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.sample_records r where r.id = (to_jsonb(new) ->> tg_argv[0])::uuid) then
    raise exception 'Sample accounts have no tuition or pay.' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function private.refuse_sample_money() from public, anon, authenticated;

create trigger refuse_sample_money before insert on public.invoices for each row execute function private.refuse_sample_money('student_id');
create trigger refuse_sample_money before insert on public.student_tuitions for each row execute function private.refuse_sample_money('student_id');
create trigger refuse_sample_money before insert on public.payment_claims for each row execute function private.refuse_sample_money('student_id');
create trigger refuse_sample_money before insert on public.teacher_pay_rates for each row execute function private.refuse_sample_money('teacher_id');
create trigger refuse_sample_money before insert on public.teacher_payouts for each row execute function private.refuse_sample_money('teacher_id');

-- What a sample account does never notifies real people.
create or replace function private.skip_sample_notification()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.sample_records r where r.id = (select auth.uid()))
     and not exists (select 1 from public.sample_records r where r.id = new.user_id) then
    return null;
  end if;
  return new;
end;
$$;
revoke all on function private.skip_sample_notification() from public, anon, authenticated;
create trigger skip_sample_notification before insert on public.notifications for each row execute function private.skip_sample_notification();

-- -----------------------------------------------------------------------------
-- Accounts
-- -----------------------------------------------------------------------------

/** Login names of the sample accounts, for the staff page. */
create or replace function public.sample_accounts()
returns table (account_kind text, login_name text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (private.has_permission('students.write') and private.has_permission('users.manage')) then
    raise exception 'You do not have permission to do this.' using errcode = '42501';
  end if;
  return query
    select replace(r.kind, '_account', ''), p.email
    from public.sample_records r join public.profiles p on p.id = r.id
    where r.kind like '%\_account' order by r.kind;
end;
$$;

/**
 * Creates the sample class, student and teacher the first time, and gives both
 * accounts new random passwords, returned once to the caller.
 */
create or replace function public.issue_sample_accounts()
returns table (account_kind text, login_name text, initial_password text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  course uuid;
  class uuid;
  person uuid;
  account uuid;
  person_name text;
begin
  if not (private.has_permission('students.write') and private.has_permission('users.manage')) then
    raise exception 'You do not have permission to do this.' using errcode = '42501';
  end if;
  -- Two clicks at once must not create two sets.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('sample_accounts'));

  if not exists (select 1 from public.sample_records) then
    course := gen_random_uuid();
    class := gen_random_uuid();
    insert into public.sample_records values (course, 'course'), (class, 'class');
    insert into public.courses (id, code, name, subject_id, status)
    select course, 'KHOAMAU', 'Khóa học mẫu', s.id, 'active'
    from public.subjects s order by (s.code = 'ANH') desc, s.code limit 1;
    insert into public.classes (id, code, name, course_id, status, start_date, delivery_mode)
    values (class, 'LOPMAU', 'Lớp mẫu', course, 'active', private.academy_today(), 'in_person');
  else
    select r.id into class from public.sample_records r where r.kind = 'class';
  end if;

  foreach account_kind in array array['student', 'teacher'] loop
    initial_password := private.random_password();
    login_name := case account_kind when 'student' then 'hocsinhmau@bsmart' else 'giaovienmau@bsmart' end;
    person_name := case account_kind when 'student' then 'Học sinh mẫu' else 'Giáo viên mẫu' end;
    select r.id into account from public.sample_records r where r.kind = account_kind || '_account';

    if account is null then
      account := gen_random_uuid();
      person := gen_random_uuid();
      insert into public.sample_records values (account, account_kind || '_account'), (person, account_kind);
      insert into auth.users (
        instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
        raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
        confirmation_token, recovery_token, email_change, email_change_token_new
      ) values (
        '00000000-0000-0000-0000-000000000000', account, 'authenticated', 'authenticated',
        login_name, extensions.crypt(initial_password, extensions.gen_salt('bf', 10)), now(),
        jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', account_kind),
        jsonb_build_object('full_name', person_name), now(), now(), '', '', '', ''
      );
      insert into auth.identities (id, provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
      values (gen_random_uuid(), account::text, account,
        jsonb_build_object('sub', account::text, 'email', login_name, 'email_verified', true), 'email', now(), now(), now());
      if account_kind = 'student' then
        insert into public.students (id, profile_id, student_code, full_name, status) values (person, account, 'HSMAU', person_name, 'active');
        insert into public.enrollments (student_id, class_id, status, enrolled_on) values (person, class, 'active', private.academy_today());
      else
        insert into public.teachers (id, profile_id, teacher_code, full_name, status) values (person, account, 'GVMAU', person_name, 'active');
        insert into public.class_members (class_id, teacher_id, member_role) values (class, person, 'lead_teacher');
      end if;
      perform private.audit('user.account_created', 'profile', account::text, login_name);
    else
      perform private.assert_can_manage_user(account);
      select p.email into login_name from public.profiles p where p.id = account;
      update auth.users u
      set encrypted_password = extensions.crypt(initial_password, extensions.gen_salt('bf', 10)), updated_at = now()
      where u.id = account;
      delete from auth.sessions x where x.user_id = account;
      perform private.audit('user.password_reset', 'profile', account::text, login_name);
    end if;
    return next;
  end loop;
end;
$$;

revoke all on function public.sample_accounts() from public, anon;
revoke all on function public.issue_sample_accounts() from public, anon;
grant execute on function public.sample_accounts() to authenticated;
grant execute on function public.issue_sample_accounts() to authenticated;
