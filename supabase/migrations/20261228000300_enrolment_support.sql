-- =============================================================================
-- Course registration from the website, linking accounts, help for families,
-- achievements on the home page and class ratings.
-- =============================================================================

insert into public.permissions (code, description) values
  ('support.ask',    'Ask the academy for help and read the answers'),
  ('support.manage', 'Answer help requests and edit the frequently asked questions'),
  ('reviews.write',  'Rate the classes they attend'),
  ('reviews.read',   'Read class ratings');

insert into public.role_permissions (role_code, permission_code, scope) values
  ('super_admin', 'support.manage', 'all'),
  ('admin',       'support.manage', 'all'),
  ('teacher',     'support.ask',    'own'),
  ('parent',      'support.ask',    'own'),
  ('student',     'support.ask',    'own'),
  ('member',      'support.ask',    'own'),
  ('super_admin', 'reviews.read',   'all'),
  ('admin',       'reviews.read',   'all'),
  ('student',     'reviews.write',  'own');

-- Active accounts holding a permission academy-wide (to notify them).
create or replace function private.staff_with(required_permission text)
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(distinct p.id), '{}')
  from public.profiles p
  where p.is_active and (
    exists (select 1 from public.role_permissions rp
            where rp.role_code = p.role_code and rp.permission_code = required_permission and rp.scope = 'all')
    or exists (select 1 from public.user_permissions up
               where up.profile_id = p.id and up.permission_code = required_permission and up.scope = 'all')
  );
$$;

-- -----------------------------------------------------------------------------
-- Registrations
-- -----------------------------------------------------------------------------
create type public.registration_status as enum ('new', 'contacted', 'approved', 'rejected');

create table public.registrations (
  id             uuid primary key default gen_random_uuid(),
  student_name   text not null check (btrim(student_name) <> '' and char_length(student_name) <= 120),
  date_of_birth  date check (date_of_birth > date '1900-01-01'),
  school_name    text check (char_length(school_name) <= 150),
  parent_name    text check (char_length(parent_name) <= 120),
  phone          text not null check (phone ~ '^\+?[0-9 .-]{8,20}$'),
  email          text check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(email) <= 254),
  course_id      uuid references public.courses (id) on delete set null,
  message        text check (char_length(message) <= 1000),
  consent_at     timestamptz not null default now(),
  status         public.registration_status not null default 'new',
  staff_note     text check (char_length(staff_note) <= 500),
  student_id     uuid references public.students (id) on delete set null,
  handled_by     uuid references public.profiles (id) on delete set null,
  handled_at     timestamptz,
  created_at     timestamptz not null default now()
);

create index registrations_status_idx on public.registrations (status, created_at desc);
create index registrations_phone_idx on public.registrations (phone, created_at);

-- The only way in for visitors: validates, limits repeats, returns nothing private.
create or replace function public.submit_registration(
  student_name text, date_of_birth date, school_name text, parent_name text,
  phone text, email text, target_course uuid, message text, consent boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  clean_phone text := btrim(coalesce(submit_registration.phone, ''));
begin
  if consent is not true then
    raise exception 'Please agree to the use of your details so that we can contact you.' using errcode = '22023';
  end if;
  -- Children are registered by an adult.
  if submit_registration.date_of_birth > private.academy_today() - interval '16 years'
     and coalesce(btrim(submit_registration.parent_name), '') = '' then
    raise exception 'Enter the name of a parent or guardian for students under 16.' using errcode = '22023';
  end if;
  if target_course is not null and not exists (select 1 from public.website_courses() w where w.id = target_course) then
    raise exception 'Choose a course from the list.' using errcode = '22023';
  end if;
  if (select count(*) from public.registrations r where r.phone = clean_phone and r.created_at > now() - interval '1 day') >= 3
     or (select count(*) from public.registrations r where r.created_at > now() - interval '1 hour') >= 100 then
    raise exception 'We already have your registration and will call you soon.' using errcode = '22023';
  end if;

  insert into public.registrations (student_name, date_of_birth, school_name, parent_name, phone, email, course_id, message)
  values (btrim(submit_registration.student_name), submit_registration.date_of_birth,
          nullif(btrim(submit_registration.school_name), ''), nullif(btrim(submit_registration.parent_name), ''),
          clean_phone, nullif(lower(btrim(submit_registration.email)), ''), target_course, nullif(btrim(submit_registration.message), ''));

  perform private.notify(private.staff_with('students.write'), 'system', 'New registration: ' || btrim(submit_registration.student_name),
    clean_phone, '/registrations', null, 'registration:' || gen_random_uuid());
end;
$$;

-- Gives an existing sign-in account to a student or parent record.
create or replace function private.link_account(account_email text, target_student uuid, target_parent uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  account public.profiles;
  new_role text := case when target_student is not null then 'student' else 'parent' end;
begin
  select * into account from public.profiles where lower(email) = lower(btrim(account_email));
  if not found then
    raise exception 'No account uses this e-mail yet. Ask them to sign up on the website first.' using errcode = 'P0002';
  end if;
  if account.role_code not in ('member', new_role) then
    raise exception 'This account already has another role.' using errcode = '22023';
  end if;
  if exists (select 1 from public.students s where s.profile_id = account.id)
     or exists (select 1 from public.parents p where p.profile_id = account.id) then
    raise exception 'This account is already linked to someone.' using errcode = '23505';
  end if;
  if target_student is not null then
    update public.students set profile_id = account.id where id = target_student and profile_id is null;
  else
    update public.parents set profile_id = account.id where id = target_parent and profile_id is null;
  end if;
  if not found then
    raise exception 'This person already has a sign-in account.' using errcode = '23505';
  end if;
  update public.profiles set role_code = new_role where id = account.id and role_code <> new_role;
end;
$$;

create or replace function public.link_person_account(account_email text, target_student uuid default null, target_parent uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (private.has_permission('students.write') and private.has_permission('users.manage')) then
    raise exception 'You do not have permission to do this.' using errcode = '42501';
  end if;
  if num_nonnulls(target_student, target_parent) <> 1 then
    raise exception 'Choose a student or a parent.' using errcode = '22023';
  end if;
  perform private.link_account(account_email, target_student, target_parent);
end;
$$;

create or replace function public.set_registration_status(target_registration uuid, new_status public.registration_status, note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.has_permission('students.write') then
    raise exception 'You do not have permission to do this.' using errcode = '42501';
  end if;
  if new_status = 'approved' then
    raise exception 'Use approval to create the student.' using errcode = '22023';
  end if;
  update public.registrations
  set status = new_status, staff_note = nullif(btrim(note), ''), handled_by = (select auth.uid()), handled_at = now()
  where id = target_registration and status <> 'approved';
  if not found then
    raise exception 'Registration not found or already approved.' using errcode = 'P0002';
  end if;
end;
$$;

-- Approval: creates the student (and parent), optionally enrols them in a class
-- and gives them the account that signed up with the same e-mail.
create or replace function public.approve_registration(target_registration uuid, target_class uuid default null, account_for text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  reg public.registrations;
  new_student uuid;
  new_parent uuid;
begin
  if not (private.has_permission('students.write') and private.has_permission('parents.write') and private.has_permission('enrollments.write')) then
    raise exception 'You do not have permission to do this.' using errcode = '42501';
  end if;
  select * into reg from public.registrations where id = target_registration for update;
  if not found or reg.status = 'approved' then
    raise exception 'Registration not found or already approved.' using errcode = 'P0002';
  end if;
  if account_for is not null and (account_for not in ('student', 'parent') or reg.email is null) then
    raise exception 'There is no e-mail to link an account with.' using errcode = '22023';
  end if;

  insert into public.students (full_name, date_of_birth, school_name, phone, email, joined_on)
  values (reg.student_name, reg.date_of_birth, reg.school_name,
          case when reg.parent_name is null then reg.phone end,
          case when reg.parent_name is null then reg.email end, private.academy_today())
  returning id into new_student;

  if reg.parent_name is not null then
    -- A parent we already know (same name and phone) gets a second child, not a second record.
    select p.id into new_parent from public.parents p
    where p.deleted_at is null and lower(p.full_name) = lower(reg.parent_name)
      and regexp_replace(coalesce(p.phone, ''), '\D', '', 'g') = regexp_replace(reg.phone, '\D', '', 'g')
    limit 1;
    if new_parent is null then
      insert into public.parents (full_name, phone, email) values (reg.parent_name, reg.phone, reg.email) returning id into new_parent;
    end if;
    insert into public.student_parents (student_id, parent_id, relationship, is_primary_contact)
    values (new_student, new_parent, 'guardian', true);
  end if;

  if target_class is not null then
    perform public.enroll_student(new_student, target_class);
  end if;

  if account_for is not null then
    if not private.has_permission('users.manage') then
      raise exception 'You do not have permission to manage users.' using errcode = '42501';
    end if;
    if account_for = 'parent' and new_parent is null then
      raise exception 'This registration has no parent.' using errcode = '22023';
    end if;
    perform private.link_account(reg.email, case when account_for = 'student' then new_student end,
      case when account_for = 'parent' then new_parent end);
  end if;

  update public.registrations
  set status = 'approved', student_id = new_student, handled_by = (select auth.uid()), handled_at = now()
  where id = reg.id;
  perform private.audit('registration.approved', 'student', new_student::text, reg.student_name);
  return new_student;
end;
$$;

-- -----------------------------------------------------------------------------
-- Help: frequently asked questions and requests answered by staff
-- -----------------------------------------------------------------------------
create type public.support_topic as enum ('learning', 'schedule', 'tuition', 'technical', 'other');
create type public.support_status as enum ('open', 'answered', 'closed');

create table public.faqs (
  id           uuid primary key default gen_random_uuid(),
  topic        public.support_topic not null default 'other',
  question     text not null check (btrim(question) <> '' and char_length(question) <= 300),
  answer       text not null check (btrim(answer) <> '' and char_length(answer) <= 3000),
  is_published boolean not null default true,
  sort_order   integer not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create trigger faqs_set_updated_at before update on public.faqs
  for each row execute function private.set_updated_at();

create sequence public.support_number_seq;

create table public.support_requests (
  id              uuid primary key default gen_random_uuid(),
  number          text not null unique,
  requester_id    uuid not null references public.profiles (id) on delete cascade,
  requester_name  text not null default '',
  topic           public.support_topic not null,
  subject         text not null check (btrim(subject) <> '' and char_length(subject) <= 150),
  status          public.support_status not null default 'open',
  created_at      timestamptz not null default now(),
  last_message_at timestamptz not null default now()
);
create index support_requests_requester_idx on public.support_requests (requester_id, last_message_at desc);
create index support_requests_status_idx on public.support_requests (status, last_message_at);

create table public.support_messages (
  id          uuid primary key default gen_random_uuid(),
  request_id  uuid not null references public.support_requests (id) on delete cascade,
  sender_id   uuid references public.profiles (id) on delete set null,
  sender_name text not null default '',
  from_staff  boolean not null default false,
  body        text not null check (btrim(body) <> '' and char_length(body) <= 4000),
  created_at  timestamptz not null default now()
);
create index support_messages_request_idx on public.support_messages (request_id, created_at);

create or replace function private.owns_support_request(target_request uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.support_requests r where r.id = target_request and r.requester_id = (select auth.uid()));
$$;

create or replace function public.reply_support(target_request uuid, message text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  request public.support_requests;
  staff boolean := private.has_permission('support.manage');
  me uuid := (select auth.uid());
  my_name text;
begin
  select * into request from public.support_requests where id = target_request for update;
  if not found or not (staff or (request.requester_id = me and private.has_permission('support.ask', 'own'))) then
    raise exception 'Help request not found.' using errcode = 'P0002';
  end if;
  -- Staff asking for help themselves are the requester, not the answerer.
  staff := staff and request.requester_id <> me;
  if not staff and (select count(*) from public.support_messages m where m.sender_id = me and m.created_at > now() - interval '1 hour') >= 20 then
    raise exception 'You are writing very quickly. Please wait a while.' using errcode = '22023';
  end if;
  my_name := coalesce(nullif((select full_name from public.profiles where id = me), ''), 'BSmart');
  insert into public.support_messages (request_id, sender_id, sender_name, from_staff, body)
  values (request.id, me, my_name, staff, btrim(message));
  update public.support_requests set status = case when staff then 'answered' else 'open' end::public.support_status, last_message_at = now()
  where id = request.id;
  if staff then
    perform private.notify(array[request.requester_id], 'message', 'Help answered: ' || request.subject, left(btrim(message), 140),
      '/support/' || request.id, null, 'support:' || gen_random_uuid());
  else
    perform private.notify(private.staff_with('support.manage'), 'message', 'Help needed: ' || request.subject, left(btrim(message), 140),
      '/support/' || request.id, null, 'support:' || gen_random_uuid());
  end if;
end;
$$;

create or replace function public.open_support(request_topic public.support_topic, request_subject text, message text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  new_id uuid;
begin
  if not private.has_permission('support.ask', 'own') then
    raise exception 'You do not have permission to do this.' using errcode = '42501';
  end if;
  if (select count(*) from public.support_requests r where r.requester_id = me and r.created_at > now() - interval '1 day') >= 10 then
    raise exception 'You have opened many requests today. Please continue in an existing one.' using errcode = '22023';
  end if;
  insert into public.support_requests (number, requester_id, requester_name, topic, subject)
  values ('HT' || lpad(nextval('public.support_number_seq')::text, 5, '0'), me,
          coalesce(nullif((select full_name from public.profiles where id = me), ''), (select email from public.profiles where id = me), ''),
          request_topic, btrim(request_subject))
  returning id into new_id;
  perform public.reply_support(new_id, message);
  return new_id;
end;
$$;

create or replace function public.close_support(target_request uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.support_requests set status = 'closed'
  where id = target_request and (requester_id = (select auth.uid()) or private.has_permission('support.manage'));
  if not found then
    raise exception 'Help request not found.' using errcode = 'P0002';
  end if;
end;
$$;

-- Instant answers (AI, grounded on the FAQ): counted per person, nothing stored.
create table public.support_ai_usage (
  id         bigint generated always as identity primary key,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  asked_at   timestamptz not null default now()
);
create index support_ai_usage_idx on public.support_ai_usage (profile_id, asked_at);

create or replace function public.begin_support_answer()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.has_permission('support.ask', 'own') then
    raise exception 'You do not have permission to do this.' using errcode = '42501';
  end if;
  if (select count(*) from public.support_ai_usage u where u.profile_id = (select auth.uid()) and u.asked_at > now() - interval '1 hour') >= 10
     or (select count(*) from public.support_ai_usage u where u.asked_at > now() - interval '1 day') >= 500 then
    raise exception 'You have asked many questions. Please send your question to the academy instead.' using errcode = '22023';
  end if;
  insert into public.support_ai_usage (profile_id) values ((select auth.uid()));
end;
$$;

-- How the app itself works; the academy edits or extends these.
insert into public.faqs (topic, question, answer, sort_order) values
  ('technical', 'Làm sao để vào lớp học trực tuyến?', 'Đăng nhập, mở mục "Lớp trực tuyến" và bấm "Vào buổi học". Nút mở trước giờ học 15 phút.', 10),
  ('learning', 'Nộp bài tập ở đâu?', 'Mở mục "Bài tập", chọn bài cần làm rồi bấm nút làm bài. Sau khi giáo viên chấm và trả bài, điểm cùng nhận xét hiện ngay tại bài đó.', 20),
  ('tuition', 'Đóng học phí như thế nào?', 'Mở mục "Học phí", bấm "Thanh toán" ở khoản cần đóng và quét mã QR bằng ứng dụng ngân hàng. Chuyển xong, bấm "Tôi đã chuyển khoản" để trung tâm kiểm tra và gửi biên lai.', 30),
  ('tuition', 'Vì sao tài khoản bị tạm dừng học?', 'Khi học phí quá hạn lâu hơn thời gian trung tâm quy định, phần học tập tạm dừng cho đến khi học phí được thanh toán. Điểm số và bài làm vẫn được giữ nguyên. Nếu gia đình cần thêm thời gian, hãy gửi yêu cầu hỗ trợ.', 40),
  ('technical', 'Quên mật khẩu thì làm sao?', 'Ở trang đăng nhập, bấm "Quên mật khẩu", nhập e-mail và mở liên kết được gửi đến hộp thư để đặt mật khẩu mới.', 50),
  ('schedule', 'Xem lịch học ở đâu?', 'Mở mục "Thời khóa biểu" để xem lịch từng tuần. Khi lịch thay đổi, ứng dụng gửi thông báo cho học sinh và phụ huynh.', 60);

-- -----------------------------------------------------------------------------
-- Achievements (home page) and class ratings
-- -----------------------------------------------------------------------------
create table public.achievements (
  id           uuid primary key default gen_random_uuid(),
  value        text not null check (btrim(value) <> '' and char_length(value) <= 30),
  label        text not null check (btrim(label) <> '' and char_length(label) <= 120),
  detail       text not null default '' check (char_length(detail) <= 300),
  is_published boolean not null default false,
  sort_order   integer not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create trigger achievements_set_updated_at before update on public.achievements
  for each row execute function private.set_updated_at();

create table public.class_reviews (
  id         uuid primary key default gen_random_uuid(),
  class_id   uuid not null references public.classes (id) on delete cascade,
  student_id uuid not null references public.students (id) on delete cascade,
  rating     integer not null check (rating between 1 and 5),
  comment    text not null default '' check (char_length(comment) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (class_id, student_id)
);
create index class_reviews_student_idx on public.class_reviews (student_id);
create trigger class_reviews_set_updated_at before update on public.class_reviews
  for each row execute function private.set_updated_at();

create or replace function public.rate_class(target_class uuid, stars integer, words text default '')
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := private.current_student_id();
begin
  if me is null or not private.has_permission('reviews.write', 'own') or not private.is_class_student(target_class) then
    raise exception 'You can only rate classes you attend.' using errcode = '42501';
  end if;
  if stars is null or stars not between 1 and 5 then
    raise exception 'Choose 1 to 5 stars.' using errcode = '22023';
  end if;
  insert into public.class_reviews (class_id, student_id, rating, comment)
  values (target_class, me, stars, btrim(coalesce(words, '')))
  on conflict (class_id, student_id) do update set rating = excluded.rating, comment = excluded.comment;
end;
$$;

-- -----------------------------------------------------------------------------
-- Row level security and grants
-- -----------------------------------------------------------------------------
alter table public.registrations enable row level security;
alter table public.faqs enable row level security;
alter table public.support_requests enable row level security;
alter table public.support_messages enable row level security;
alter table public.support_ai_usage enable row level security;
alter table public.achievements enable row level security;
alter table public.class_reviews enable row level security;

create policy registrations_select on public.registrations for select to authenticated
  using ((select private.has_permission('students.write')));

create policy faqs_select_public on public.faqs for select to anon using (is_published);
create policy faqs_select on public.faqs for select to authenticated
  using (is_published or (select private.has_permission('support.manage')));
create policy faqs_write on public.faqs for all to authenticated
  using ((select private.has_permission('support.manage'))) with check ((select private.has_permission('support.manage')));

create policy support_requests_select on public.support_requests for select to authenticated
  using (requester_id = (select auth.uid()) or (select private.has_permission('support.manage')));
create policy support_messages_select on public.support_messages for select to authenticated
  using (private.owns_support_request(request_id) or (select private.has_permission('support.manage')));
create policy support_ai_usage_select on public.support_ai_usage for select to authenticated
  using (profile_id = (select auth.uid()));

create policy achievements_select_public on public.achievements for select to anon using (is_published);
create policy achievements_select on public.achievements for select to authenticated
  using (is_published or (select private.has_permission('site.write')));
create policy achievements_write on public.achievements for all to authenticated
  using ((select private.has_permission('site.write'))) with check ((select private.has_permission('site.write')));

-- Ratings go to the office only, so students can be frank; teachers do not see them.
create policy class_reviews_select on public.class_reviews for select to authenticated
  using ((select private.has_permission('reviews.read')) or student_id = private.current_student_id());

revoke all on public.registrations, public.support_requests, public.support_messages, public.support_ai_usage,
  public.class_reviews, public.faqs, public.achievements from anon;
grant select on public.faqs, public.achievements to anon;
revoke insert, update, delete on public.registrations, public.support_requests, public.support_messages,
  public.support_ai_usage, public.class_reviews from authenticated;

revoke all on function
  public.submit_registration(text, date, text, text, text, text, uuid, text, boolean),
  public.link_person_account(text, uuid, uuid),
  public.set_registration_status(uuid, public.registration_status, text),
  public.approve_registration(uuid, uuid, text),
  public.reply_support(uuid, text), public.open_support(public.support_topic, text, text), public.close_support(uuid),
  public.begin_support_answer(), public.rate_class(uuid, integer, text)
from public, anon;
grant execute on function
  public.submit_registration(text, date, text, text, text, text, uuid, text, boolean),
  public.link_person_account(text, uuid, uuid),
  public.set_registration_status(uuid, public.registration_status, text),
  public.approve_registration(uuid, uuid, text),
  public.reply_support(uuid, text), public.open_support(public.support_topic, text, text), public.close_support(uuid),
  public.begin_support_answer(), public.rate_class(uuid, integer, text)
to authenticated;
grant execute on function public.submit_registration(text, date, text, text, text, text, uuid, text, boolean) to anon;

revoke all on all functions in schema private from public, anon;
grant execute on all functions in schema private to authenticated;
grant execute on function private.is_public_object(text), private.is_public_target(uuid, uuid) to anon;
-- link_account trusts its caller; only the checked functions above use it.
revoke execute on function private.link_account(text, uuid, uuid) from authenticated;

-- The admin website page lists these columns, which were added after the
-- column grants on teachers. RLS on the table still decides the rows.
grant select (public_bio, public_photo_path, show_on_website) on public.teachers to authenticated;
