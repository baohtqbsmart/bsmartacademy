-- A teacher opens handed-in work again, for one student, so that the student can
-- do it once more. The earlier attempt stays. For tests this is new; homework
-- already had it (resubmission_allowed), but not after the due date or closing.

alter table public.test_attempts add column retake_allowed boolean not null default false;
comment on column public.test_attempts.retake_allowed is
  'Set by a teacher on the latest attempt: the student may start one more, beyond the attempt limit and the closing time.';

create or replace function public.set_test_retake(target_attempt_id uuid, allowed boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  attempt public.test_attempts;
  test public.tests;
begin
  if allowed is null or not private.can_grade_attempt(target_attempt_id) then
    raise exception 'You can only manage tests from classes you teach.' using errcode = '42501';
  end if;
  select * into attempt from public.test_attempts where id = target_attempt_id for update;
  select * into test from public.tests where id = attempt.test_id;
  if test.status not in ('published', 'closed') then
    raise exception 'Restore the test before reopening it.' using errcode = '22023';
  end if;
  if attempt.status = 'in_progress' then
    raise exception 'The student is still working on this attempt.' using errcode = '22023';
  end if;
  if exists (select 1 from public.test_attempts x
             where x.test_id = attempt.test_id and x.student_id = attempt.student_id and x.attempt_number > attempt.attempt_number) then
    raise exception 'Only the latest attempt can be reopened.' using errcode = '22023';
  end if;
  if attempt.retake_allowed = allowed then
    return;
  end if;
  update public.test_attempts set retake_allowed = allowed where id = attempt.id;
  perform private.audit(case when allowed then 'test.reopened' else 'test.reopen_withdrawn' end, 'test', test.id::text, test.title,
    jsonb_build_object('attempt_id', attempt.id, 'student_id', attempt.student_id, 'attempt', attempt.attempt_number));
  if allowed then
    perform private.notify(private.family_of(attempt.student_id), 'new_assignment', 'Reopened: ' || test.title, '',
      '/tests/' || test.id, attempt.student_id, 'retake:' || attempt.id);
  end if;
end;
$$;
revoke all on function public.set_test_retake(uuid, boolean) from public, anon;
grant execute on function public.set_test_retake(uuid, boolean) to authenticated;

-- As before, plus: a reopened test starts whatever its limit or closing time.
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
  retake boolean;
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

  select count(*) into taken from public.test_attempts where test_id = test.id and student_id = me;
  -- Reopened by the teacher: one more attempt, also after the test has closed.
  retake := coalesce((select a.retake_allowed from public.test_attempts a
                      where a.test_id = test.id and a.student_id = me and a.attempt_number = taken for update), false);
  if not retake then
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
    if taken >= test.max_attempts then
      raise exception 'You have used all % attempt(s) for this test.', test.max_attempts using errcode = '22023';
    end if;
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
      case when retake then 'infinity'::timestamptz else coalesce(test.available_until, 'infinity'::timestamptz) end
    ), 'infinity'::timestamptz)
  )
  returning id into new_id;
  return new_id;
end;
$$;

-- As before, plus: no marks per question or correct answers while the student
-- still has a reopened attempt to do.
create or replace function private.review_open(target_attempt_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.test_attempts a join public.tests t on t.id = a.test_id
    where a.id = target_attempt_id
      and not exists (
        select 1 from public.test_attempts x
        where x.test_id = t.id and x.student_id = a.student_id
          and (x.status = 'in_progress' or (x.retake_allowed and not exists (
            select 1 from public.test_attempts later
            where later.test_id = t.id and later.student_id = a.student_id and later.attempt_number > x.attempt_number)))
      )
      and case t.review_policy
        when 'never' then false
        when 'after_close' then t.status in ('closed', 'archived')
        else t.status in ('closed', 'archived')
          -- no attempts left
          or (select count(*) from public.test_attempts x where x.test_id = t.id and x.student_id = a.student_id) >= t.max_attempts
      end
  );
$$;

-- -----------------------------------------------------------------------------
-- Homework
-- -----------------------------------------------------------------------------
create or replace function public.start_submission(target_assignment_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := private.current_student_id();
  work public.assignments;
  latest public.submissions;
  has_latest boolean;
  new_id uuid;
begin
  if me is null or not private.has_permission('submissions.write', 'own') then
    raise exception 'Only students can work on assignments.' using errcode = '42501';
  end if;

  select * into work from public.assignments where id = target_assignment_id;
  if not found or not private.assignment_released(work.status, work.publish_at) or not private.is_class_student(work.class_id) then
    raise exception 'Assignment not found.' using errcode = 'P0002';
  end if;

  select * into latest from public.submissions
  where assignment_id = work.id and student_id = me
  order by attempt desc limit 1
  for update;
  has_latest := found;

  if has_latest and latest.status = 'in_progress' then
    return latest.id;
  end if;
  -- Reopened by the teacher: also after the assignment has closed.
  if private.assignment_effective_status(work.status, work.publish_at) <> 'published'
     and not (has_latest and latest.resubmission_allowed) then
    raise exception 'This assignment is closed.' using errcode = '22023';
  end if;
  if has_latest and not latest.resubmission_allowed then
    raise exception 'You have already submitted this assignment.' using errcode = '22023';
  end if;
  if not has_latest and work.due_at is not null and now() > work.due_at and not work.allow_late then
    raise exception 'The due date has passed.' using errcode = '22023';
  end if;

  insert into public.submissions (assignment_id, student_id, attempt, answers, response_text, deadline_at)
  values (
    work.id, me, coalesce(latest.attempt, 0) + 1,
    coalesce(latest.answers, '{}'), latest.response_text,
    case when work.time_limit_minutes is not null then now() + make_interval(mins => work.time_limit_minutes) end
  )
  returning id into new_id;

  perform private.log_submission_event(new_id, 'started',
    case when latest.id is not null then 'Attempt ' || (latest.attempt + 1) end);
  return new_id;
end;
$$;

create or replace function public.submit_submission(target_submission_id uuid)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  work public.submissions;
  task public.assignments;
  late boolean;
  redo boolean;
begin
  select * into work from public.submissions where id = target_submission_id for update;
  if not found or work.student_id is distinct from private.current_student_id()
     or not private.has_permission('submissions.write', 'own') then
    raise exception 'Submission not found.' using errcode = 'P0002';
  end if;
  if work.status <> 'in_progress' then
    raise exception 'This work has already been submitted.' using errcode = '22023';
  end if;

  select * into task from public.assignments where id = work.assignment_id;
  -- Work the teacher reopened may be handed in after the due date or once the
  -- assignment has closed, and does not count as late.
  redo := exists (select 1 from public.submissions s
                  where s.assignment_id = work.assignment_id and s.student_id = work.student_id
                    and s.attempt = work.attempt - 1 and s.resubmission_allowed)
    and task.status <> 'archived';
  if private.assignment_effective_status(task.status, task.publish_at) <> 'published' and not redo then
    raise exception 'This assignment is closed.' using errcode = '22023';
  end if;
  late := task.due_at is not null and now() > task.due_at and not redo;
  if late and not task.allow_late then
    raise exception 'The due date has passed; late work is not accepted.' using errcode = '22023';
  end if;
  if task.requires_file and not exists (select 1 from public.submission_files f where f.submission_id = work.id) then
    raise exception 'This assignment needs at least one file.' using errcode = '22023';
  end if;
  if work.answers = '{}' and coalesce(btrim(work.response_text), '') = ''
     and not exists (select 1 from public.submission_files f where f.submission_id = work.id) then
    raise exception 'Add an answer or a file before submitting.' using errcode = '22023';
  end if;

  update public.submissions
  set status = 'submitted', submitted_at = now(), is_late = late
  where id = work.id;
  perform private.log_submission_event(work.id, 'submitted', case when late then 'Late' end);
  return now();
end;
$$;

-- As before, plus: the family is told.
create or replace function public.set_resubmission(target_submission_id uuid, allowed boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  work public.submissions;
begin
  if not private.can_grade_submission(target_submission_id) then
    raise exception 'You can only manage work from classes you teach.' using errcode = '42501';
  end if;
  select * into work from public.submissions where id = target_submission_id for update;
  if work.status = 'in_progress' then
    raise exception 'The student is still working on this attempt.' using errcode = '22023';
  end if;
  if exists (select 1 from public.submissions s
             where s.assignment_id = work.assignment_id and s.student_id = work.student_id and s.attempt > work.attempt) then
    raise exception 'Only the latest attempt can be reopened.' using errcode = '22023';
  end if;
  update public.submissions set resubmission_allowed = allowed where id = work.id;
  perform private.log_submission_event(work.id,
    (case when allowed then 'resubmission_allowed' else 'resubmission_revoked' end)::public.submission_event);
  if allowed then
    perform private.notify(private.family_of(work.student_id), 'new_assignment',
      'Reopened: ' || (select title from public.assignments where id = work.assignment_id), '',
      '/assignments/' || work.assignment_id, work.student_id, 'reopened:' || work.id);
  end if;
end;
$$;
