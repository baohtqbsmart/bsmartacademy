-- =============================================================================
-- Sign-in accounts for students
--
-- Staff create the accounts of current students in one go, or give a student a
-- new password (login names are not e-mail addresses, so students cannot use
-- "Forgot password"). The password is random, returned once to the caller and
-- stored only as a hash; Auth makes the student choose their own at first use.
-- =============================================================================

-- "Nguyễn Thị Thùy Trâm" -> "tramntt@bsmart" (given name + initials), then
-- "tramntt2@bsmart" when the name is taken.
create or replace function private.new_login_name(person_name text, fallback text)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  words text[] := array_remove(regexp_split_to_array(
    regexp_replace(lower(extensions.unaccent(coalesce(person_name, ''))), '[^a-z0-9 ]', '', 'g'), ' +'), '');
  base text;
  candidate text;
  n int := 1;
begin
  base := coalesce(words[cardinality(words)], regexp_replace(lower(fallback), '[^a-z0-9]', '', 'g'));
  for i in 1 .. cardinality(words) - 1 loop
    base := base || left(words[i], 1);
  end loop;
  candidate := base || '@bsmart';
  while exists (select 1 from auth.users u where lower(u.email) = candidate) loop
    n := n + 1;
    candidate := base || n || '@bsmart';
  end loop;
  return candidate;
end;
$$;

-- Five letters and four digits, without characters that look alike.
create or replace function private.random_password()
returns text
language sql
volatile
set search_path = ''
as $$
  select string_agg(case when i <= 5 then substr('abcdefghkmnpqrstuvwxyz', 1 + get_byte(b, i - 1) % 22, 1)
                         else substr('23456789', 1 + get_byte(b, i - 1) % 8, 1) end, '' order by i)
  from (select extensions.gen_random_bytes(9) as b) r, generate_series(1, 9) i
$$;

create or replace function public.issue_student_passwords(target_students uuid[])
returns table (student_id uuid, login_name text, initial_password text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  target record;
  account uuid;
  account_role text;
begin
  if not (private.has_permission('students.write') and private.has_permission('users.manage')) then
    raise exception 'You do not have permission to do this.' using errcode = '42501';
  end if;
  if coalesce(cardinality(target_students), 0) not between 1 and 200 then
    raise exception 'Choose between 1 and 200 students.' using errcode = '22023';
  end if;

  for target in
    select s.id, s.full_name, s.student_code, s.profile_id
    from public.students s
    where s.id = any (target_students) and s.status = 'active' and s.deleted_at is null
    order by s.student_code
    for update
  loop
    initial_password := private.random_password();
    account := target.profile_id;

    if account is null then
      account := gen_random_uuid();
      login_name := private.new_login_name(target.full_name, target.student_code);
      insert into auth.users (
        instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
        raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
        confirmation_token, recovery_token, email_change, email_change_token_new
      ) values (
        '00000000-0000-0000-0000-000000000000', account, 'authenticated', 'authenticated',
        login_name, extensions.crypt(initial_password, extensions.gen_salt('bf', 10)), now(),
        jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'student', 'must_change_password', true),
        jsonb_build_object('full_name', target.full_name), now(), now(), '', '', '', ''
      );
      insert into auth.identities (id, provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
      values (gen_random_uuid(), account::text, account,
        jsonb_build_object('sub', account::text, 'email', login_name, 'email_verified', true), 'email', now(), now(), now());
      update public.students s set profile_id = account where s.id = target.id;
      perform private.audit('user.account_created', 'profile', account::text, login_name);
    else
      -- Rank rules apply, and this never touches staff or parent accounts.
      perform private.assert_can_manage_user(account);
      select p.role_code, p.email into account_role, login_name from public.profiles p where p.id = account;
      if account_role <> 'student' then
        raise exception 'This account already has another role.' using errcode = '22023';
      end if;
      update auth.users u
      set encrypted_password = extensions.crypt(initial_password, extensions.gen_salt('bf', 10)), updated_at = now()
      where u.id = account;
      update public.profiles p set must_change_password = true where p.id = account;
      delete from auth.sessions x where x.user_id = account;
      perform private.audit('user.password_reset', 'profile', account::text, login_name);
    end if;

    student_id := target.id;
    return next;
  end loop;

  if student_id is null then
    raise exception 'Only current students can get an account.' using errcode = '22023';
  end if;
end;
$$;

revoke all on function private.new_login_name(text, text) from public, anon, authenticated;
revoke all on function private.random_password() from public, anon, authenticated;
revoke all on function public.issue_student_passwords(uuid[]) from public, anon;
grant execute on function public.issue_student_passwords(uuid[]) to authenticated;
