-- =============================================================================
-- Monthly fees: scholarships, a fee per class or per student, and a discount
-- for several subjects.
--
--   tuition_rates                      what changes the price, from which month
--   tuition_settings.subject_discounts percent by number of subjects
--   monthly_tuition()                  what everyone pays in one month
--   issue_monthly_tuition()            makes that month's invoices
--   set_tuition_rate()                 changes a fee, unpaid invoices included
--
-- The fee is worked out from: the student's own rate or scholarship, else the
-- class fee, else the course's monthly plan. Paid invoices are never touched.
-- =============================================================================

alter table public.tuition_settings
  add column subject_discounts numeric(5, 2)[] not null default '{}'
    check (cardinality(subject_discounts) <= 10 and array_position(subject_discounts, null) is null
           and 0 <= all (subject_discounts) and 100 >= all (subject_discounts));
comment on column public.tuition_settings.subject_discounts is
  'Percent off by number of subjects studied: the n-th value is for n subjects, the last one also for more.';

create table public.tuition_rates (
  id              uuid primary key default gen_random_uuid(),
  class_id        uuid references public.classes (id) on delete restrict,
  student_id      uuid references public.students (id) on delete restrict,
  kind            text not null check (kind in ('fee', 'scholarship', 'standard')),
  amount          numeric(14, 0) check (amount > 0),
  percent         numeric(5, 2) check (percent > 0 and percent <= 100),
  from_month      date not null check (extract(day from from_month) = 1),
  reason          text check (char_length(reason) <= 300),
  created_by      uuid references public.profiles (id) on delete set null,
  created_by_name text not null default '',
  created_at      timestamptz not null default now(),
  unique nulls not distinct (class_id, student_id, from_month),
  check (class_id is not null or student_id is not null),
  check (student_id is not null or kind = 'fee'),
  check ((kind = 'fee') = (amount is not null)),
  check ((kind = 'scholarship') = (percent is not null))
);
comment on table public.tuition_rates is
  'Class fee (no student), or one student''s own fee, scholarship or return to the class fee; without a class it covers all the student''s classes.';
create index tuition_rates_student_idx on public.tuition_rates (student_id);
create index tuition_rates_created_by_idx on public.tuition_rates (created_by);

alter table public.tuition_rates enable row level security;
revoke all on public.tuition_rates from anon, authenticated;
grant select on public.tuition_rates to authenticated;
create policy tuition_rates_select on public.tuition_rates for select to authenticated
  using ((select private.has_permission('tuition.read', 'all')));
select private.hide_sample_rows('tuition_rates');
create trigger refuse_sample_money before insert on public.tuition_rates for each row execute function private.refuse_sample_money('student_id');

/** The course's monthly plan. */
create or replace function private.monthly_plan(target_course uuid)
returns public.tuition_plans
language sql
stable
security definer
set search_path = ''
as $$
  select p from public.tuition_plans p
  where p.course_id = target_course and p.payment_schedule = 'monthly' and p.is_active and p.deleted_at is null
  order by p.created_at desc, p.code limit 1;
$$;

/** What a student pays for a class in a month (the first day of it). `fee` is null when no price is known. */
create or replace function private.monthly_fee(target_student uuid, target_class uuid, target_month date)
returns table (base numeric, subjects integer, subject_percent numeric, kind text, percent numeric, fee numeric, reason text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  own public.tuition_rates;
  plan public.tuition_plans;
  discounts numeric[];
begin
  select r.amount into base from public.tuition_rates r
  where r.class_id = target_class and r.student_id is null and r.from_month <= target_month
  order by r.from_month desc limit 1;
  if base is null then
    plan := private.monthly_plan((select c.course_id from public.classes c where c.id = target_class));
    base := round(plan.amount / plan.duration_months);
  end if;

  select count(distinct co.subject_id) into subjects
  from public.enrollments e
  join public.classes c on c.id = e.class_id and c.deleted_at is null
  join public.courses co on co.id = c.course_id
  where e.student_id = target_student
    and e.enrolled_on < target_month + interval '1 month'
    and (e.status = 'active' or (e.status in ('completed', 'withdrawn') and e.ended_on >= (target_month + interval '1 month - 1 day')::date));
  select s.subject_discounts into discounts from public.tuition_settings s;
  subject_percent := coalesce(discounts[least(subjects, cardinality(discounts))], 0);

  -- The latest one counts; for the same month, the one for this class.
  select * into own from public.tuition_rates r
  where r.student_id = target_student and (r.class_id = target_class or r.class_id is null) and r.from_month <= target_month
  order by r.from_month desc, r.class_id nulls last limit 1;

  kind := coalesce(own.kind, 'standard');
  reason := own.reason;
  -- A scholarship and the discount for several subjects do not add up: the higher one counts.
  percent := case kind when 'fee' then 0 when 'scholarship' then greatest(own.percent, subject_percent) else subject_percent end;
  fee := case when kind = 'fee' then own.amount
              when percent = 100 then 0
              else round(base * (100 - percent) / 100) end;
  return next;
end;
$$;

/** Every student and class of one month, with the fee and the invoice if there is one. */
create or replace function public.monthly_tuition(target_month date)
returns table (
  student_id uuid, student_name text, student_code text, class_id uuid, class_code text, class_name text,
  base numeric, subjects integer, kind text, percent numeric, fee numeric, reason text, has_plan boolean,
  invoiced numeric, paid numeric, other_charge boolean, previous_amount numeric
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  first_day date := date_trunc('month', target_month)::date;
  next_month date := (date_trunc('month', target_month) + interval '1 month')::date;
begin
  if not private.has_permission('tuition.read', 'all') then
    raise exception 'You do not have permission to do this.' using errcode = '42501';
  end if;
  return query
    select s.id, s.full_name, s.student_code, c.id, c.code, c.name,
           f.base, f.subjects, f.kind, f.percent, f.fee, f.reason,
           (private.monthly_plan(c.course_id)).id is not null,
           made.amount, made.paid,
           exists (select 1 from public.invoices o
                   where o.student_id = s.id and o.status = 'open' and o.student_tuition_id is null
                     and o.revenue_category = 'teaching' and o.due_date >= first_day and o.due_date < next_month),
           (select b.amount from public.invoice_balances b
            join public.student_tuitions t on t.id = b.student_tuition_id
            join public.tuition_plans p on p.id = t.plan_id and p.course_id = c.course_id
            where b.student_id = s.id and b.invoice_status = 'open' and b.due_date < first_day
            order by b.due_date desc limit 1)
    from public.enrollments e
    join public.students s on s.id = e.student_id and s.deleted_at is null and s.status = 'active'
    join public.classes c on c.id = e.class_id and c.deleted_at is null and c.status = 'active'
    cross join lateral private.monthly_fee(s.id, c.id, first_day) f
    left join lateral (
      select sum(b.amount) as amount, sum(b.paid) as paid
      from public.invoice_balances b
      join public.student_tuitions t on t.id = b.student_tuition_id
      join public.tuition_plans p on p.id = t.plan_id and p.course_id = c.course_id
      where b.student_id = s.id and b.invoice_status = 'open' and b.due_date >= first_day and b.due_date < next_month
    ) made on true
    where e.status = 'active' and e.enrolled_on < next_month
      and s.id <> all (private.hidden_sample_ids())
    order by c.code, s.full_name;
end;
$$;

/**
 * Makes the invoices of one month for the chosen students and classes.
 * items: [{student_id, class_id, fee}]; the fee the user saw must still be right.
 */
create or replace function public.issue_monthly_tuition(target_month date, due_on date, items jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  first_day date := date_trunc('month', target_month)::date;
  line record;
  plan public.tuition_plans;
  tuition uuid;
  made integer := 0;
begin
  if not private.has_permission('tuition.write') then
    raise exception 'You do not have permission to manage tuition.' using errcode = '42501';
  end if;
  if due_on is null or date_trunc('month', due_on)::date <> first_day then
    raise exception 'The due date must be in the chosen month.' using errcode = '22023';
  end if;
  -- Two people pressing at once must not bill twice.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('monthly_tuition'));

  for line in
    select x.student_id, x.class_id, x.fee as expected, m.class_code, m.fee, m.invoiced, m.has_plan
    from (select distinct i.* from jsonb_to_recordset(items) as i (student_id uuid, class_id uuid, fee numeric)) x
    left join public.monthly_tuition(first_day) m on m.student_id = x.student_id and m.class_id = x.class_id
  loop
    if line.invoiced is not null or line.has_plan is not true or line.fee is distinct from line.expected or coalesce(line.fee, 0) = 0 then
      raise exception 'The list has changed. Reload the page and try again.' using errcode = '22023';
    end if;
    plan := private.monthly_plan((select c.course_id from public.classes c where c.id = line.class_id));

    select t.id into tuition from public.student_tuitions t
    join public.tuition_plans p on p.id = t.plan_id
    where t.student_id = line.student_id and t.status = 'active' and p.course_id = plan.course_id
    order by t.created_at desc limit 1;
    if tuition is null then
      insert into public.student_tuitions (student_id, plan_id, plan_name, course_name, original_amount, start_date, created_by)
      select line.student_id, plan.id, plan.name, co.name, plan.amount, due_on, (select auth.uid())
      from public.courses co where co.id = plan.course_id
      returning id into tuition;
    end if;

    insert into public.invoices (invoice_number, student_id, student_tuition_id, description, amount, issue_date, due_date)
    values ('', line.student_id, tuition, 'Học phí lớp ' || line.class_code || ' – tháng ' || to_char(first_day, 'FMMM/YYYY'),
            line.fee, least(private.academy_today(), due_on), due_on);
    made := made + 1;
  end loop;
  return made;
end;
$$;

/**
 * A class fee (no student), or one student's own fee, scholarship or return to
 * the class fee (no class: all the student's classes), from a month on.
 * With change_unpaid, monthly invoices due from then on that nobody has paid
 * anything on are made again with the new fee (a full scholarship voids them).
 */
create or replace function public.set_tuition_rate(
  target_class uuid, target_student uuid, rate_kind text, new_amount numeric, new_percent numeric,
  start_month date, rate_reason text, change_unpaid boolean
)
returns table (changed integer, removed integer, kept integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  first_day date := date_trunc('month', start_month)::date;
  inv record;
  new_fee numeric;
  note text := nullif(btrim(rate_reason), '');
begin
  if not private.has_permission('tuition.write') then
    raise exception 'You do not have permission to manage tuition.' using errcode = '42501';
  end if;
  if target_class is not null and (target_class = any (private.hidden_sample_ids())
      or not exists (select 1 from public.classes c where c.id = target_class and c.deleted_at is null)) then
    raise exception 'Class not found.' using errcode = 'P0002';
  end if;
  if target_student is not null then
    if not exists (select 1 from public.students s where s.id = target_student and s.deleted_at is null) then
      raise exception 'Student not found.' using errcode = 'P0002';
    end if;
    if target_class is not null and not exists (
      select 1 from public.enrollments e where e.student_id = target_student and e.class_id = target_class) then
      raise exception 'The student is not in this class.' using errcode = '22023';
    end if;
  end if;

  insert into public.tuition_rates (class_id, student_id, kind, amount, percent, from_month, reason, created_by, created_by_name)
  values (target_class, target_student, rate_kind,
          case when rate_kind = 'fee' then new_amount end, case when rate_kind = 'scholarship' then new_percent end,
          first_day, note, (select auth.uid()),
          coalesce((select p.full_name from public.profiles p where p.id = (select auth.uid())), ''))
  on conflict (class_id, student_id, from_month) do update set
    kind = excluded.kind, amount = excluded.amount, percent = excluded.percent, reason = excluded.reason,
    created_by = excluded.created_by, created_by_name = excluded.created_by_name, created_at = now();

  changed := 0; removed := 0; kept := 0;
  if change_unpaid then
    for inv in
      select distinct on (i.id) i.*, c.id as class_id,
             exists (select 1 from public.payments p where p.invoice_id = i.id and p.status = 'completed')
             or exists (select 1 from public.payment_claims pc where pc.invoice_id = i.id and pc.status = 'pending') as touched
      from public.invoices i
      join public.student_tuitions t on t.id = i.student_tuition_id
      join public.tuition_plans p on p.id = t.plan_id and p.payment_schedule = 'monthly'
      join public.classes c on c.course_id = p.course_id
      join public.enrollments e on e.class_id = c.id and e.student_id = i.student_id and e.status = 'active'
      where i.status = 'open' and i.due_date >= first_day
        and (target_student is null or i.student_id = target_student)
        and (target_class is null or c.id = target_class)
      order by i.id, c.id
    loop
      select f.fee into new_fee from private.monthly_fee(inv.student_id, inv.class_id, date_trunc('month', inv.due_date)::date) f;
      if new_fee is null or new_fee = inv.amount then
        continue;
      end if;
      if inv.touched then
        kept := kept + 1;
        continue;
      end if;
      update public.invoices i set status = 'void', voided_at = now(),
        void_reason = left('Điều chỉnh học phí' || coalesce(': ' || note, ''), 300)
      where i.id = inv.id;
      if new_fee = 0 then
        removed := removed + 1;
      else
        insert into public.invoices (invoice_number, student_id, student_tuition_id, description, amount, issue_date, due_date, revenue_category)
        values ('', inv.student_id, inv.student_tuition_id, inv.description, new_fee, inv.issue_date, inv.due_date, inv.revenue_category);
        changed := changed + 1;
      end if;
    end loop;
  end if;

  perform private.audit('tuition.rate_set', case when target_student is null then 'class' else 'student' end,
    coalesce(target_student, target_class)::text,
    coalesce((select s.full_name from public.students s where s.id = target_student), (select c.name from public.classes c where c.id = target_class)),
    jsonb_build_object('kind', rate_kind, 'amount', new_amount, 'percent', new_percent, 'from', first_day, 'changed', changed, 'removed', removed));
  return next;
end;
$$;

revoke all on function private.monthly_plan(uuid), private.monthly_fee(uuid, uuid, date) from public, anon, authenticated;
revoke all on function public.monthly_tuition(date), public.issue_monthly_tuition(date, date, jsonb),
  public.set_tuition_rate(uuid, uuid, text, numeric, numeric, date, text, boolean) from public, anon;
grant execute on function public.monthly_tuition(date), public.issue_monthly_tuition(date, date, jsonb),
  public.set_tuition_rate(uuid, uuid, text, numeric, numeric, date, text, boolean) to authenticated;
