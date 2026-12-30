-- Leaving the test screen: the first time the student is warned, the second
-- time the attempt is handed in. Teachers may switch it off for one test.
-- Tests with a spoken answer are never watched: recording needs another app.

alter table public.tests add column leave_guard boolean not null default true;
comment on column public.tests.leave_guard is 'Warn when a student leaves the test screen, hand the attempt in the second time.';

alter table public.test_attempts
  add column opened_at   timestamptz,
  add column away_since  timestamptz,
  add column leave_count integer not null default 0 check (leave_count >= 0);
comment on column public.test_attempts.away_since is 'Set while the student is away from the test screen (that absence is already counted).';

/**
 * The test screen tells what happens to it:
 *   opened   - shown (again); not the first time means the student had left
 *   reloaded - the same page loaded again, which is not leaving
 *   left     - another tab or app is in front, or the screen is off
 *   returned - in front again
 */
create or replace function public.report_test_screen(target_attempt_id uuid, event text)
returns table (leaves integer, closed boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  attempt public.test_attempts;
  counts boolean;
begin
  if event is null or event not in ('opened', 'reloaded', 'left', 'returned') then
    raise exception 'Unknown event.' using errcode = '22023';
  end if;
  select * into attempt from public.test_attempts where id = target_attempt_id for update;
  if not found or attempt.student_id is distinct from private.current_student_id()
     or not private.has_permission('test_attempts.write', 'own') then
    raise exception 'Attempt not found.' using errcode = 'P0002';
  end if;

  if attempt.status = 'in_progress'
     and exists (select 1 from public.tests t where t.id = attempt.test_id and t.leave_guard)
     and not exists (select 1 from public.test_questions q where q.test_id = attempt.test_id and q.question_type = 'speaking') then
    counts := attempt.away_since is null
      and (event = 'left' or (event = 'opened' and attempt.opened_at is not null));
    update public.test_attempts a set
      opened_at = coalesce(a.opened_at, now()),
      away_since = case when event = 'left' then coalesce(a.away_since, now()) end,
      leave_count = a.leave_count + counts::integer
    where a.id = attempt.id
    returning * into attempt;
    if attempt.leave_count >= 2 then
      perform private.finalize_attempt(attempt.id, true);
      attempt.status := 'submitted';
    end if;
  end if;
  return query select attempt.leave_count, attempt.status <> 'in_progress';
end;
$$;
revoke all on function public.report_test_screen(uuid, text) from public, anon;
grant execute on function public.report_test_screen(uuid, text) to authenticated;
