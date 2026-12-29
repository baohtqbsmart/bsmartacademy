-- =============================================================================
-- Exams made from a Word or PDF file.
--
--   tests.scheme          the marking scheme the teacher chose: MOET (Bộ GD&ĐT)
--                         or Cambridge; scheme_level is the target CEFR level
--   test_sections         parts of an exam: instructions, reading passage,
--                         recording, picture
--   test_questions        + section_id and area (what the question tests:
--                         stress, reading...), so results show what is weak
--   writing_grades        AI marks for essays, per criterion of the scheme
--   ai_grader             proves that a mark comes from this website's server
--
-- Also: true/false groups of statements, answer lists that are complete
-- (anything else is wrong at once), permanent deletion of a test with its
-- results, and the data behind the results file.
-- =============================================================================

create type public.exam_scheme as enum ('moet', 'cambridge');

alter table public.tests
  add column scheme public.exam_scheme,
  add column scheme_level public.cefr_level;

comment on column public.tests.scheme is 'Marking scheme chosen by the teacher; decides the writing criteria and part scoring.';

create table public.test_sections (
  id           uuid primary key default gen_random_uuid(),
  test_id      uuid not null references public.tests (id) on delete cascade,
  position     integer not null check (position > 0),
  title        text not null default '' check (char_length(title) <= 300),
  instructions text check (char_length(instructions) <= 5000),
  passage      text check (char_length(passage) <= 30000),
  audio_path   text,
  image_path   text,
  constraint test_sections_position_unique unique (test_id, position)
);

alter table public.test_questions
  add column section_id uuid references public.test_sections (id) on delete set null,
  add column area text check (btrim(area) <> '' and char_length(area) <= 80);

create index test_questions_section_idx on public.test_questions (section_id);

-- -----------------------------------------------------------------------------
-- Question shapes and grading
--
--   true_false with statements   {statements: [..], scale?: 'moet'}   {values: [bool..]}   {values: [bool|null..]}
--   short answers                key.strict = true: the accepted list is complete
-- -----------------------------------------------------------------------------

-- Same answer: ignoring case, spacing, final punctuation and curly quotes;
-- numbers compare by value ("1,50" = "1.5").
create or replace function private.same_answer(expected text, given text, case_sensitive boolean default false)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  a text := private.normalize_answer(translate(expected, '’‘“”−–', '''''""--'), case_sensitive);
  b text := private.normalize_answer(translate(given, '’‘“”−–', '''''""--'), case_sensitive);
begin
  if a = b then
    return true;
  end if;
  a := replace(a, ' ', '');
  b := replace(b, ' ', '');
  return a ~ '^-?\d{1,15}([.,]\d{1,15})?$' and b ~ '^-?\d{1,15}([.,]\d{1,15})?$'
     and replace(a, ',', '.')::numeric = replace(b, ',', '.')::numeric;
end;
$$;

create or replace function private.prepare_question_content(qtype public.question_type, prompt text, content jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  c jsonb := coalesce(content, '{}');
  n integer;
begin
  if coalesce(jsonb_typeof(c), '') <> 'object' then
    raise exception 'Question content must be an object.' using errcode = '22023';
  end if;

  if private.is_choice_question(qtype, c) then
    if not private.is_string_array(c -> 'options', 2, 8) then
      raise exception 'Give between 2 and 8 non-empty options.' using errcode = '22023';
    end if;
  end if;

  case qtype
    when 'listening' then
      if coalesce(c ->> 'format', '') not in ('choice', 'text') then
        raise exception 'Choose how students answer the listening question.' using errcode = '22023';
      end if;
    when 'matching' then
      if not private.is_string_array(c -> 'left', 2, 10) or not private.is_string_array(c -> 'right', 2, 10)
         or jsonb_array_length(c -> 'left') <> jsonb_array_length(c -> 'right') then
        raise exception 'Matching needs 2 to 10 complete pairs.' using errcode = '22023';
      end if;
    when 'true_false' then
      -- A group of statements, each true or false (Part II of the 2025 MOET format).
      if c ? 'statements' and not private.is_string_array(c -> 'statements', 2, 10, 2000) then
        raise exception 'A true/false group needs 2 to 10 statements.' using errcode = '22023';
      end if;
    when 'fill_blank' then
      n := (char_length(prompt) - char_length(replace(prompt, '___', ''))) / 3;
      if n < 1 or n > 20 then
        raise exception 'Mark each blank in the question with ___ (1 to 20 blanks).' using errcode = '22023';
      end if;
      c := jsonb_set(c, '{blank_count}', to_jsonb(n));
    when 'sentence_transformation', 'error_correction' then
      if coalesce(btrim(c ->> 'source_text'), '') = '' then
        raise exception 'Give the sentence the student works on.' using errcode = '22023';
      end if;
    else
      null;
  end case;
  return c;
end;
$$;

create or replace function private.check_question_key(qtype public.question_type, content jsonb, answer jsonb)
returns void
language plpgsql
immutable
set search_path = ''
as $$
declare
  k jsonb := coalesce(answer, '{}');
  n integer;
begin
  if coalesce(jsonb_typeof(k), '') <> 'object' then
    raise exception 'The answer key must be an object.' using errcode = '22023';
  end if;
  if qtype = 'multiple_choice' or (qtype = 'listening' and content ->> 'format' = 'choice') then
    if coalesce(jsonb_typeof(k -> 'correct'), '') <> 'number'
       or not private.is_index_array(jsonb_build_array(k -> 'correct'), jsonb_array_length(content -> 'options')) then
      raise exception 'Mark the correct option.' using errcode = '22023';
    end if;
  elsif qtype = 'multiple_response' then
    if not private.is_index_array(k -> 'correct', jsonb_array_length(content -> 'options'))
       or coalesce(jsonb_array_length(k -> 'correct'), 0) = 0
       or (select count(distinct e) from jsonb_array_elements(k -> 'correct') e) <> jsonb_array_length(k -> 'correct') then
      raise exception 'Mark at least one correct option.' using errcode = '22023';
    end if;
  elsif qtype = 'true_false' and content ? 'statements' then
    if coalesce(jsonb_typeof(k -> 'values'), '') <> 'array'
       or jsonb_array_length(k -> 'values') <> jsonb_array_length(content -> 'statements')
       or exists (select 1 from jsonb_array_elements(k -> 'values') v where jsonb_typeof(v) <> 'boolean') then
      raise exception 'Choose true or false for every statement.' using errcode = '22023';
    end if;
  elsif qtype = 'true_false' then
    if coalesce(jsonb_typeof(k -> 'correct'), '') <> 'boolean' then
      raise exception 'Choose true or false as the correct answer.' using errcode = '22023';
    end if;
  elsif qtype = 'matching' then
    n := jsonb_array_length(content -> 'left');
    if not private.is_index_array(k -> 'pairs', n) or coalesce(jsonb_array_length(k -> 'pairs'), -1) <> n
       or (select count(distinct e) from jsonb_array_elements(k -> 'pairs') e) <> n then
      raise exception 'Each item must match exactly one answer.' using errcode = '22023';
    end if;
  elsif qtype = 'fill_blank' then
    n := (content ->> 'blank_count')::integer;
    if coalesce(jsonb_typeof(k -> 'blanks'), '') <> 'array' or jsonb_array_length(k -> 'blanks') <> n
       or exists (select 1 from jsonb_array_elements(k -> 'blanks') b where not private.is_string_array(b, 1, 20, 200)) then
      raise exception 'Give at least one accepted answer for every blank.' using errcode = '22023';
    end if;
  elsif qtype in ('short_answer', 'sentence_transformation', 'error_correction') then
    if k ? 'accepted' and not private.is_string_array(k -> 'accepted', 0, 50, 1000) then
      raise exception 'Accepted answers must be non-empty text.' using errcode = '22023';
    end if;
    if k -> 'strict' = 'true'::jsonb and coalesce(jsonb_array_length(k -> 'accepted'), 0) = 0 then
      raise exception 'Give at least one accepted answer.' using errcode = '22023';
    end if;
  end if;
end;
$$;

create or replace function private.grade_response(
  qtype public.question_type,
  content jsonb,
  answer jsonb,
  response jsonb,
  points numeric,
  out score numeric,
  out needs_review boolean
)
language plpgsql
immutable
set search_path = ''
as $$
declare
  correct_set integer[];
  chosen integer[];
  hits integer;
  total integer;
  ok integer := 0;
  cs boolean;
begin
  needs_review := false;
  -- Unanswered questions score 0 and need nobody's attention.
  if response is null or response = '{}'::jsonb
     or (response ? 'text' and btrim(coalesce(response ->> 'text', '')) = '')
     or (response ? 'choices' and jsonb_array_length(response -> 'choices') = 0) then
    score := 0;
    return;
  end if;

  if qtype = 'multiple_choice' or (qtype = 'listening' and content ->> 'format' = 'choice') then
    score := case when (response ->> 'choice')::integer = (answer ->> 'correct')::integer then points else 0 end;
  elsif qtype = 'true_false' and content ? 'statements' then
    total := jsonb_array_length(answer -> 'values');
    for i in 0 .. total - 1 loop
      if jsonb_typeof(response -> 'values' -> i) = 'boolean' and response -> 'values' -> i = answer -> 'values' -> i then
        ok := ok + 1;
      end if;
    end loop;
    if content ->> 'scale' = 'moet' and total = 4 then
      -- Decision 764/QD-BGDDT (2024): 1, 2, 3, 4 right statements earn 0.1, 0.25, 0.5, 1.
      score := round(points * (array[0, 0.1, 0.25, 0.5, 1])[ok + 1], 2);
    else
      score := round(points * ok / total, 2);
    end if;
  elsif qtype = 'true_false' then
    score := case when response -> 'value' = answer -> 'correct' then points else 0 end;
  elsif qtype = 'multiple_response' then
    -- Partial credit: right choices minus wrong choices, never below zero.
    correct_set := array(select (jsonb_array_elements_text(answer -> 'correct'))::integer);
    chosen := array(select distinct (jsonb_array_elements_text(response -> 'choices'))::integer);
    hits := cardinality(array(select unnest(chosen) intersect select unnest(correct_set)));
    score := round(points * greatest(0, hits - (cardinality(chosen) - hits))::numeric / cardinality(correct_set), 2);
  elsif qtype = 'matching' then
    total := jsonb_array_length(answer -> 'pairs');
    for i in 0 .. total - 1 loop
      if (response -> 'pairs' ->> i)::integer = (answer -> 'pairs' ->> i)::integer then
        ok := ok + 1;
      end if;
    end loop;
    score := round(points * ok / total, 2);
  elsif qtype = 'fill_blank' then
    cs := coalesce((answer ->> 'case_sensitive')::boolean, false);
    total := jsonb_array_length(answer -> 'blanks');
    for i in 0 .. total - 1 loop
      if exists (
        select 1 from jsonb_array_elements_text(answer -> 'blanks' -> i) a
        where private.same_answer(a, response -> 'blanks' ->> i, cs)
          and btrim(coalesce(response -> 'blanks' ->> i, '')) <> ''
      ) then
        ok := ok + 1;
      end if;
    end loop;
    score := round(points * ok / total, 2);
  elsif qtype in ('short_answer', 'sentence_transformation', 'error_correction') then
    -- A listed answer earns full marks automatically; anything else goes to the teacher.
    if exists (
      select 1 from jsonb_array_elements_text(coalesce(answer -> 'accepted', '[]')) a
      where private.same_answer(a, response ->> 'text')
    ) then
      score := points;
    elsif answer -> 'strict' = 'true'::jsonb then
      -- The answer list is complete: anything else is wrong, straight away.
      score := 0;
    else
      score := null;
      needs_review := true;
    end if;
  else
    -- essay, speaking, listening with a written answer
    score := null;
    needs_review := true;
  end if;
end;
$$;

create or replace function private.check_test_answer()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  attempt public.test_attempts;
  q public.test_questions;
  r jsonb := new.response;
  n integer;
begin
  if tg_op = 'UPDATE' then
    new.attempt_id := old.attempt_id;
    new.test_question_id := old.test_question_id;
  end if;
  select * into attempt from public.test_attempts where id = new.attempt_id;
  if not (new.test_question_id = any (attempt.question_order)) then
    raise exception 'This question is not part of the attempt.' using errcode = '22023';
  end if;

  -- Graders and the hand-in function change scores, never responses; an
  -- empty row (added when an attempt is handed in) carries no answer.
  if (tg_op = 'UPDATE' and new.response is not distinct from old.response)
     or (tg_op = 'INSERT' and new.response is null) then
    return new;
  end if;
  if attempt.status <> 'in_progress' then
    raise exception 'This attempt has been handed in and can no longer be changed.' using errcode = '42501';
  end if;
  if attempt.deadline_at is not null and now() > attempt.deadline_at + interval '30 seconds' then
    raise exception 'Time is up for this attempt.' using errcode = '22023';
  end if;
  new.updated_at := now();
  if r is null or r = '{}'::jsonb then
    return new;
  end if;

  select * into q from public.test_questions where id = new.test_question_id;
  if coalesce(jsonb_typeof(r), '') <> 'object' then
    raise exception 'The answer is not in the expected format.' using errcode = '22023';
  end if;

  if q.question_type = 'multiple_choice' or (q.question_type = 'listening' and q.content ->> 'format' = 'choice') then
    if coalesce(jsonb_typeof(r -> 'choice'), '') <> 'number'
       or not private.is_index_array(jsonb_build_array(r -> 'choice'), jsonb_array_length(q.content -> 'options')) then
      raise exception 'Choose one of the options.' using errcode = '22023';
    end if;
  elsif q.question_type = 'multiple_response' then
    if not private.is_index_array(r -> 'choices', jsonb_array_length(q.content -> 'options')) then
      raise exception 'Choose among the options.' using errcode = '22023';
    end if;
  elsif q.question_type = 'true_false' and q.content ? 'statements' then
    if coalesce(jsonb_typeof(r -> 'values'), '') <> 'array'
       or jsonb_array_length(r -> 'values') <> jsonb_array_length(q.content -> 'statements')
       or exists (select 1 from jsonb_array_elements(r -> 'values') v where jsonb_typeof(v) not in ('boolean', 'null')) then
      raise exception 'Answer true or false.' using errcode = '22023';
    end if;
  elsif q.question_type = 'true_false' then
    if coalesce(jsonb_typeof(r -> 'value'), '') <> 'boolean' then
      raise exception 'Answer true or false.' using errcode = '22023';
    end if;
  elsif q.question_type = 'matching' then
    n := jsonb_array_length(q.content -> 'left');
    if not private.is_index_array(r -> 'pairs', n, true) or coalesce(jsonb_array_length(r -> 'pairs'), -1) <> n then
      raise exception 'The matching answer is not in the expected format.' using errcode = '22023';
    end if;
  elsif q.question_type = 'fill_blank' then
    if coalesce(jsonb_typeof(r -> 'blanks'), '') <> 'array' or jsonb_array_length(r -> 'blanks') > (q.content ->> 'blank_count')::integer
       or exists (select 1 from jsonb_array_elements(r -> 'blanks') b where jsonb_typeof(b) <> 'string' or char_length(b #>> '{}') > 200) then
      raise exception 'The answer is not in the expected format.' using errcode = '22023';
    end if;
  elsif q.question_type = 'speaking' then
    if coalesce(jsonb_typeof(r -> 'file'), '') <> 'object' or coalesce(r -> 'file' ->> 'mime', '') not like 'audio/%' then
      raise exception 'Upload an audio recording.' using errcode = '22023';
    end if;
    perform private.validate_upload(
      r -> 'file' ->> 'path', 'test-attempts/' || new.attempt_id, r -> 'file' ->> 'name',
      r -> 'file' ->> 'mime', (r -> 'file' ->> 'size')::bigint
    );
  else
    if coalesce(jsonb_typeof(r -> 'text'), '') <> 'string' or char_length(r ->> 'text') > 10000 then
      raise exception 'Answers can be at most 10,000 characters.' using errcode = '22023';
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.start_test(target_test_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := private.current_student_id();
  test public.tests;
  open_attempt public.test_attempts;
  taken integer;
  ordering uuid[];
  orders jsonb;
  new_id uuid;
begin
  if me is null or not private.has_permission('test_attempts.write', 'own') then
    raise exception 'Only students can take tests.' using errcode = '42501';
  end if;
  select * into test from public.tests where id = target_test_id;
  if not found or test.status not in ('published', 'closed') or not private.is_class_student(test.class_id) then
    raise exception 'Test not found.' using errcode = 'P0002';
  end if;

  -- An attempt left open past its deadline is handed in first.
  select * into open_attempt from public.test_attempts
  where test_id = test.id and student_id = me and status = 'in_progress' for update;
  if found then
    if open_attempt.deadline_at is null or now() <= open_attempt.deadline_at + interval '30 seconds' then
      return open_attempt.id;
    end if;
    perform private.finalize_attempt(open_attempt.id, true);
  end if;

  if test.status <> 'published' then
    raise exception 'This test is closed.' using errcode = '22023';
  end if;
  if test.available_from is not null and now() < test.available_from then
    raise exception 'This test opens at %.', to_char(test.available_from at time zone 'Asia/Ho_Chi_Minh', 'DD/MM/YYYY HH24:MI')
      using errcode = '22023';
  end if;
  if test.available_until is not null and now() >= test.available_until then
    raise exception 'This test has closed.' using errcode = '22023';
  end if;
  select count(*) into taken from public.test_attempts where test_id = test.id and student_id = me;
  if taken >= test.max_attempts then
    raise exception 'You have used all % attempt(s) for this test.', test.max_attempts using errcode = '22023';
  end if;

  ordering := array(
    select q.id from public.test_questions q
    left join public.test_sections s on s.id = q.section_id
    where q.test_id = test.id
    -- Sections stay together; questions about a passage or a recording keep their order.
    order by s.position nulls last,
             case when test.shuffle_questions and s.passage is null and s.audio_path is null then random() end,
             q.position
  );
  select coalesce(jsonb_object_agg(q.id, (
           select jsonb_agg(i - 1 order by case when test.shuffle_options then random() end, i)
           from generate_series(1, jsonb_array_length(coalesce(q.content -> 'options', q.content -> 'right'))) i
         )), '{}')
  into orders
  from public.test_questions q
  where q.test_id = test.id and (q.content ? 'options' or q.content ? 'right');

  insert into public.test_attempts (test_id, student_id, attempt_number, question_order, option_orders, deadline_at)
  values (
    test.id, me, taken + 1, ordering, orders,
    nullif(least(
      coalesce(now() + make_interval(mins => test.time_limit_minutes), 'infinity'::timestamptz),
      coalesce(test.available_until, 'infinity'::timestamptz)
    ), 'infinity'::timestamptz)
  )
  returning id into new_id;
  return new_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- Sections
-- -----------------------------------------------------------------------------

-- Recordings and pictures of an exam live under tests/<test_id>/.
create or replace function private.check_test_media(media text, target_test_id uuid, audio boolean)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if media is null then
    return;
  end if;
  if media !~ ('^tests/' || target_test_id || '/[0-9a-f-]{36}\.' || case when audio then '(mp3|m4a|wav|webm)' else '(png|jpg|jpeg|webp)' end || '$') then
    raise exception 'Question media must be an uploaded audio file or picture.' using errcode = '22023';
  end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'assignment-files' and o.name = media) then
    raise exception 'The question''s media file was not found.' using errcode = 'P0002';
  end if;
end;
$$;

-- Text changes only while the test is a draft; a forgotten recording or
-- picture can still be added afterwards.
create or replace function private.guard_test_sections()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  target uuid := coalesce(new.test_id, old.test_id);
begin
  if tg_op <> 'DELETE' then
    perform private.check_test_media(new.audio_path, target, true);
    perform private.check_test_media(new.image_path, target, false);
    new.instructions := nullif(btrim(new.instructions), '');
    new.passage := nullif(btrim(new.passage), '');
  end if;
  if tg_op = 'UPDATE' and (new.id, new.test_id, new.position, new.title, new.instructions, new.passage)
     is not distinct from (old.id, old.test_id, old.position, old.title, old.instructions, old.passage) then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.test_id <> old.test_id then
    raise exception 'Questions cannot move to another test.' using errcode = '22023';
  end if;
  if exists (select 1 from public.tests t where t.id = target and t.status <> 'draft') then
    raise exception 'Questions can only change while the test is a draft.' using errcode = '22023';
  end if;
  return coalesce(new, old);
end;
$$;

create trigger test_sections_guard
  before insert or update or delete on public.test_sections
  for each row execute function private.guard_test_sections();

-- A question's section belongs to the same test; its picture is this test's.
create or replace function private.check_test_question_section()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.section_id is not null
     and not exists (select 1 from public.test_sections s where s.id = new.section_id and s.test_id = new.test_id) then
    raise exception 'The section belongs to another test.' using errcode = '22023';
  end if;
  if new.media_path like 'tests/%' then
    perform private.check_test_media(new.media_path, new.test_id, false);
  end if;
  return new;
end;
$$;

create trigger test_questions_check_section
  before insert or update on public.test_questions
  for each row execute function private.check_test_question_section();

alter table public.test_sections enable row level security;

-- Seen by whoever may see the test's questions (students: once they started).
create policy test_sections_select on public.test_sections for select to authenticated using (
  private.can_edit_test(test_id)
  or (select private.has_permission('tests.read', 'all'))
  or exists (
    select 1 from public.test_attempts a where a.test_id = test_sections.test_id
      and (a.student_id = private.current_student_id()
           or ((select private.has_permission('tests.read', 'children')) and private.is_parent_of(a.student_id)))
  )
  or ((select private.has_permission('tests.read', 'assigned'))
      and exists (select 1 from public.tests t where t.id = test_id and private.is_class_teacher(t.class_id)))
);
create policy test_sections_write on public.test_sections for all to authenticated
  using (private.can_edit_test(test_id))
  with check (private.can_edit_test(test_id));
revoke all on public.test_sections from anon;

-- Creates a draft test with its sections, questions and keys in one go.
--   fields:   {class_id, title, instructions, scheme, scheme_level, time_limit_minutes, total_score}
--   sections: [{title, instructions, passage, questions: [{question_type, prompt, content, answer, explanation, points, area}]}]
create or replace function public.create_exam(fields jsonb, sections jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  new_test uuid;
  new_section uuid;
  new_question uuid;
  part record;
  item record;
  qtype public.question_type;
  prepared jsonb;
  key jsonb;
  next_position integer := 0;
  section_ids jsonb := '[]';
  question_ids jsonb := '[]';
begin
  if not private.can_write_class_tests((fields ->> 'class_id')::uuid) then
    raise exception 'You can only build tests for classes you teach.' using errcode = '42501';
  end if;
  if coalesce(jsonb_typeof(sections), '') <> 'array' or jsonb_array_length(sections) not between 1 and 40 then
    raise exception 'An exam needs between 1 and 40 parts.' using errcode = '22023';
  end if;

  insert into public.tests (class_id, title, instructions, scheme, scheme_level, time_limit_minutes, total_score)
  values (
    (fields ->> 'class_id')::uuid, fields ->> 'title', nullif(btrim(fields ->> 'instructions'), ''),
    (fields ->> 'scheme')::public.exam_scheme, (fields ->> 'scheme_level')::public.cefr_level,
    (fields ->> 'time_limit_minutes')::integer, coalesce((fields ->> 'total_score')::numeric, 10)
  )
  returning id into new_test;

  for part in select value as s, ordinality as n from jsonb_array_elements(sections) with ordinality loop
    insert into public.test_sections (test_id, position, title, instructions, passage)
    values (new_test, part.n, coalesce(btrim(part.s ->> 'title'), ''), part.s ->> 'instructions', part.s ->> 'passage')
    returning id into new_section;
    section_ids := section_ids || to_jsonb(new_section);

    for item in select value as q from jsonb_array_elements(coalesce(part.s -> 'questions', '[]')) loop
      next_position := next_position + 1;
      if next_position > 200 then
        raise exception 'An exam can have at most 200 questions.' using errcode = '22023';
      end if;
      if btrim(coalesce(item.q ->> 'prompt', '')) = '' or char_length(item.q ->> 'prompt') > 10000 then
        raise exception 'Question % needs a text of at most 10,000 characters.', next_position using errcode = '22023';
      end if;
      qtype := (item.q ->> 'question_type')::public.question_type;
      key := coalesce(item.q -> 'answer', '{}');
      begin
        prepared := private.prepare_question_content(qtype, item.q ->> 'prompt', item.q -> 'content');
        perform private.check_question_key(qtype, prepared, key);
      exception when sqlstate '22023' then
        raise exception 'Question %: %', next_position, sqlerrm using errcode = '22023';
      end;
      insert into public.test_questions (test_id, position, section_id, question_type, prompt, content, points, area)
      values (new_test, next_position, new_section, qtype, item.q ->> 'prompt', prepared,
              coalesce((item.q ->> 'points')::numeric, 1), nullif(btrim(item.q ->> 'area'), ''))
      returning id into new_question;
      insert into public.test_question_keys (test_question_id, answer, explanation)
      values (new_question, key, nullif(btrim(item.q ->> 'explanation'), ''));
      question_ids := question_ids || to_jsonb(new_question);
    end loop;
  end loop;
  if next_position = 0 then
    raise exception 'Add at least one question.' using errcode = '22023';
  end if;
  return jsonb_build_object('test_id', new_test, 'section_ids', section_ids, 'question_ids', question_ids);
end;
$$;

-- -----------------------------------------------------------------------------
-- Strengths and weaknesses
-- -----------------------------------------------------------------------------

-- Points per area of one attempt. Open to everyone who may read the attempt
-- once it is handed in: totals only, never single questions or answers.
create or replace function public.attempt_areas(target_attempt_id uuid)
returns table (area text, question_type public.question_type, questions integer, full_marks integer, earned numeric, possible numeric, awaiting integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  attempt public.test_attempts;
begin
  select * into attempt from public.test_attempts a where a.id = target_attempt_id;
  if not found or attempt.status = 'in_progress' or not private.can_read_test_attempt(attempt.student_id, attempt.test_id) then
    raise exception 'Attempt not found.' using errcode = 'P0002';
  end if;
  return query
  select q.area,
         -- Questions without an area are grouped by their type.
         case when q.area is null then q.question_type end,
         count(*)::integer,
         count(*) filter (where coalesce(ans.manual_score, ans.auto_score, 0) >= q.points)::integer,
         coalesce(sum(coalesce(ans.manual_score, ans.auto_score, 0)), 0),
         sum(q.points),
         count(*) filter (where ans.needs_review and ans.manual_score is null)::integer
  from public.test_questions q
  left join public.test_answers ans on ans.attempt_id = attempt.id and ans.test_question_id = q.id
  where q.id = any (attempt.question_order)
  group by 1, 2
  order by min(q.position);
end;
$$;

-- Every handed-in answer with its mark, for the test's results file.
create or replace function public.test_results(target_test_id uuid)
returns table (attempt_id uuid, test_question_id uuid, response jsonb, score numeric, needs_review boolean, feedback text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.can_edit_test(target_test_id) and not private.has_permission('tests.read', 'all') then
    raise exception 'You can only see results for tests from classes you teach.' using errcode = '42501';
  end if;
  return query
  select ans.attempt_id, ans.test_question_id, ans.response, coalesce(ans.manual_score, ans.auto_score),
         ans.needs_review and ans.manual_score is null, ans.feedback
  from public.test_attempts a
  join public.test_answers ans on ans.attempt_id = a.id
  where a.test_id = target_test_id and a.status <> 'in_progress'
    and private.can_read_test_attempt(a.student_id, a.test_id);
end;
$$;

-- -----------------------------------------------------------------------------
-- Permanent deletion
-- -----------------------------------------------------------------------------

-- Deletes a test with every attempt, answer and mark. The caller states how
-- many attempts they saw, so results that arrived meanwhile are never lost
-- unnoticed.
create or replace function public.delete_test(target_test_id uuid, expected_attempts integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  test public.tests;
  found_attempts integer;
begin
  select * into test from public.tests where id = target_test_id for update;
  if not found or not private.can_edit_test(target_test_id) then
    raise exception 'Test not found.' using errcode = 'P0002';
  end if;
  select count(*) into found_attempts from public.test_attempts where test_id = test.id;
  if found_attempts is distinct from expected_attempts then
    raise exception 'The number of attempts has changed. Reload the page and check again.' using errcode = '22023';
  end if;
  delete from public.test_attempts where test_id = test.id;
  delete from public.tests where id = test.id;
  perform private.audit('test.deleted', 'test', test.id::text, test.title, jsonb_build_object('attempts', found_attempts, 'class_id', test.class_id));
end;
$$;

-- -----------------------------------------------------------------------------
-- AI marking of essays
--
-- The website's server calls the AI, never the browser. The mark is written
-- with a token derived from the server's AI key; only its hash is stored, by
-- a super admin. Nobody signed in can therefore write their own mark.
-- -----------------------------------------------------------------------------
create table public.ai_grader (
  only_row      boolean primary key default true check (only_row),
  token_hash    text not null,
  registered_by uuid references public.profiles (id) on delete set null,
  registered_at timestamptz not null default now()
);
alter table public.ai_grader enable row level security;
revoke all on public.ai_grader from anon, authenticated;

create table public.writing_grades (
  attempt_id       uuid not null,
  test_question_id uuid not null,
  tries            integer not null default 0,
  started_at       timestamptz,
  scheme           public.exam_scheme,
  scheme_level     public.cefr_level,
  -- [{code, band, max, comment}]
  criteria         jsonb,
  summary          text check (char_length(summary) <= 5000),
  -- {strengths: [..], improvements: [..], corrections: [{original, corrected, reason}]}
  details          jsonb,
  model            text,
  input_tokens     integer,
  output_tokens    integer,
  graded_at        timestamptz,
  primary key (attempt_id, test_question_id),
  foreign key (attempt_id, test_question_id) references public.test_answers (attempt_id, test_question_id) on delete cascade
);
alter table public.writing_grades enable row level security;
create policy writing_grades_select on public.writing_grades for select to authenticated
  using (graded_at is not null and exists (select 1 from public.test_attempts a where a.id = attempt_id));
revoke all on public.writing_grades from anon, authenticated;
grant select on public.writing_grades to authenticated;

create or replace function private.is_ai_grader(token text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.ai_grader g where g.token_hash = encode(extensions.digest(coalesce(token, ''), 'sha256'), 'hex'));
$$;

create or replace function public.ai_grader_ready(token text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_ai_grader(token);
$$;

create or replace function public.register_ai_grader(token text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role_code = 'super_admin' and p.is_active) then
    raise exception 'Only a super administrator can switch on AI marking.' using errcode = '42501';
  end if;
  if token !~ '^[0-9a-f]{64}$' then
    raise exception 'The AI settings are invalid.' using errcode = '22023';
  end if;
  insert into public.ai_grader (token_hash, registered_by) values (encode(extensions.digest(token, 'sha256'), 'hex'), (select auth.uid()))
  on conflict (only_row) do update set token_hash = excluded.token_hash, registered_by = excluded.registered_by, registered_at = now();
  perform private.audit('ai.marking_enabled', 'ai_grader', '1', 'AI marking');
end;
$$;

-- Reserves one marking of an essay and returns what the AI needs. The student
-- (own attempt) or a teacher of the class may ask; an essay is marked by the
-- AI at most 3 times, one at a time, and at most 30 a day per student.
create or replace function public.begin_writing_grade(token text, target_attempt_id uuid, target_question_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  attempt public.test_attempts;
  test public.tests;
  q public.test_questions;
  ans public.test_answers;
  part public.test_sections;
  entry public.writing_grades;
  teacher boolean;
begin
  if not private.is_ai_grader(token) then
    raise exception 'AI marking is not switched on yet.' using errcode = '42501';
  end if;
  select * into attempt from public.test_attempts where id = target_attempt_id;
  teacher := private.can_grade_attempt(target_attempt_id);
  if attempt.id is null or not (teacher or (attempt.student_id = private.current_student_id()
                                            and private.has_permission('test_attempts.write', 'own'))) then
    raise exception 'Attempt not found.' using errcode = 'P0002';
  end if;
  if attempt.status = 'in_progress' then
    raise exception 'This attempt has not been handed in yet.' using errcode = '22023';
  end if;
  select * into q from public.test_questions where id = target_question_id and id = any (attempt.question_order) and question_type = 'essay';
  select * into ans from public.test_answers where attempt_id = attempt.id and test_question_id = target_question_id;
  if q.id is null or btrim(coalesce(ans.response ->> 'text', '')) = '' then
    raise exception 'There is no essay to mark.' using errcode = '22023';
  end if;
  if ans.manual_score is not null then
    raise exception 'The teacher has already marked this essay.' using errcode = '22023';
  end if;

  insert into public.writing_grades (attempt_id, test_question_id) values (attempt.id, q.id) on conflict do nothing;
  select * into entry from public.writing_grades where attempt_id = attempt.id and test_question_id = q.id for update;
  if entry.graded_at is not null and not teacher then
    raise exception 'This essay has already been marked.' using errcode = '22023';
  end if;
  if entry.started_at > now() - interval '3 minutes' then
    raise exception 'This essay is being marked. Please wait a moment.' using errcode = '22023';
  end if;
  if entry.tries >= 3 then
    raise exception 'The AI could not mark this essay. Your teacher will mark it.' using errcode = '22023';
  end if;
  if (select coalesce(sum(w.tries), 0) from public.writing_grades w join public.test_attempts a on a.id = w.attempt_id
      where a.student_id = attempt.student_id and w.started_at > now() - interval '1 day') >= 30 then
    raise exception 'Too many essays today. Your teacher will mark this one.' using errcode = '22023';
  end if;
  update public.writing_grades set tries = tries + 1, started_at = now() where attempt_id = attempt.id and test_question_id = q.id;

  select * into test from public.tests where id = attempt.test_id;
  select * into part from public.test_sections where id = q.section_id;
  return jsonb_build_object(
    'prompt', q.prompt, 'content', q.content, 'instructions', part.instructions, 'passage', part.passage,
    'essay', ans.response ->> 'text', 'scheme', coalesce(test.scheme, 'cambridge'), 'scheme_level', coalesce(test.scheme_level, 'b1')
  );
end;
$$;

-- Saves the AI's marks: the score is computed here from the criteria.
create or replace function public.finish_writing_grade(token text, target_attempt_id uuid, target_question_id uuid, result jsonb)
returns numeric
language plpgsql
security definer
set search_path = ''
as $$
declare
  earned numeric;
  possible numeric;
  maximum numeric;
  final numeric;
begin
  if not private.is_ai_grader(token) then
    raise exception 'AI marking is not switched on yet.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.writing_grades w where w.attempt_id = target_attempt_id and w.test_question_id = target_question_id
                   and w.started_at is not null) then
    raise exception 'There is no essay to mark.' using errcode = '22023';
  end if;
  if coalesce(jsonb_typeof(result -> 'criteria'), '') <> 'array' or jsonb_array_length(result -> 'criteria') not between 1 and 8
     or exists (select 1 from jsonb_array_elements(result -> 'criteria') c
                where coalesce(jsonb_typeof(c -> 'band'), '') <> 'number' or coalesce(jsonb_typeof(c -> 'max'), '') <> 'number'
                   or (c ->> 'band')::numeric < 0 or (c ->> 'max')::numeric <= 0 or (c ->> 'band')::numeric > (c ->> 'max')::numeric) then
    raise exception 'The AI''s marks are not in the expected format.' using errcode = '22023';
  end if;
  select sum((c ->> 'band')::numeric), sum((c ->> 'max')::numeric) into earned, possible from jsonb_array_elements(result -> 'criteria') c;
  select q.points into maximum from public.test_questions q where q.id = target_question_id;
  final := round(maximum * earned / possible, 2);

  update public.writing_grades set
    started_at = null,
    scheme = (result ->> 'scheme')::public.exam_scheme,
    scheme_level = (result ->> 'scheme_level')::public.cefr_level,
    criteria = result -> 'criteria',
    summary = result ->> 'summary',
    details = result -> 'details',
    model = result ->> 'model',
    input_tokens = (result ->> 'input_tokens')::integer,
    output_tokens = (result ->> 'output_tokens')::integer,
    graded_at = now()
  where attempt_id = target_attempt_id and test_question_id = target_question_id;

  -- A teacher who marked it meanwhile keeps the last word.
  update public.test_answers set auto_score = final, needs_review = false
  where attempt_id = target_attempt_id and test_question_id = target_question_id;
  perform private.recompute_attempt(target_attempt_id);
  return final;
end;
$$;

-- The AI failed: the essay stays with the teacher and may be tried again.
create or replace function public.fail_writing_grade(token text, target_attempt_id uuid, target_question_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_ai_grader(token) then
    raise exception 'AI marking is not switched on yet.' using errcode = '42501';
  end if;
  update public.writing_grades set started_at = null where attempt_id = target_attempt_id and test_question_id = target_question_id;
end;
$$;

do $$
declare
  signature text;
begin
  foreach signature in array array[
    'public.create_exam(jsonb, jsonb)',
    'public.attempt_areas(uuid)',
    'public.test_results(uuid)',
    'public.delete_test(uuid, integer)',
    'public.ai_grader_ready(text)',
    'public.register_ai_grader(text)',
    'public.begin_writing_grade(text, uuid, uuid)',
    'public.finish_writing_grade(text, uuid, uuid, jsonb)',
    'public.fail_writing_grade(text, uuid, uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon', signature);
    execute format('grant execute on function %s to authenticated', signature);
  end loop;
end;
$$;

-- -----------------------------------------------------------------------------
-- Storage: assignment-files/tests/<test_id>/<uuid>.<ext>
-- -----------------------------------------------------------------------------

-- Files of a test one may edit, and leftovers of a deleted test or attempt.
create or replace function private.can_manage_test_file(object_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  folder text[] := storage.foldername(object_name);
begin
  if folder[1] = 'tests' and folder[2] ~ '^[0-9a-f-]{36}$' then
    return case when exists (select 1 from public.tests t where t.id::text = folder[2])
      then private.can_edit_test(folder[2]::uuid)
      else private.has_any_permission('tests.write') end;
  elsif folder[1] = 'test-attempts' then
    return private.has_any_permission('tests.write')
       and not exists (select 1 from public.test_attempts a where a.id::text = folder[2]);
  end if;
  return false;
end;
$$;

create policy test_files_select on storage.objects for select to authenticated using (
  bucket_id = 'assignment-files' and (storage.foldername(name))[1] in ('tests', 'test-attempts') and (
    private.can_manage_test_file(name)
    or exists (select 1 from public.test_sections s where s.audio_path = name or s.image_path = name)
    or exists (select 1 from public.test_questions q where q.media_path = name)
  )
);
create policy test_files_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'assignment-files' and (storage.foldername(name))[1] = 'tests'
  and private.is_allowed_upload_name(name)
  and exists (select 1 from public.tests t where t.id::text = (storage.foldername(name))[2])
  and private.can_manage_test_file(name)
);
create policy test_files_delete on storage.objects for delete to authenticated using (
  bucket_id = 'assignment-files' and (storage.foldername(name))[1] in ('tests', 'test-attempts') and private.can_manage_test_file(name)
);

-- Only what the API roles need; the rest runs inside the functions above.
revoke all on function private.same_answer(text, text, boolean) from public, anon;
revoke all on function private.check_test_media(text, uuid, boolean) from public, anon;
revoke all on function private.guard_test_sections() from public, anon;
revoke all on function private.check_test_question_section() from public, anon;
revoke all on function private.can_manage_test_file(text) from public, anon;
revoke all on function private.is_ai_grader(text) from public, anon, authenticated;
grant execute on function private.same_answer(text, text, boolean), private.can_manage_test_file(text) to authenticated;

-- ---------------------------------------------------------------------------
-- Saving an answer again
-- ---------------------------------------------------------------------------
-- The API saves with "insert … on conflict do update", which also sets the key
-- columns, so without these grants no answer could be saved at all. The keys
-- cannot change: check_test_answer puts the old ones back.
grant update (attempt_id, test_question_id) on public.test_answers to authenticated;
