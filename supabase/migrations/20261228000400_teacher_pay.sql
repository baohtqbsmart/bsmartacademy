-- =============================================================================
-- Teacher pay: a share of the tuition collected in the month for the classes a
-- teacher leads.
--
-- * teacher_pay_rates holds each teacher's percentage (finance staff only, so
--   it is not a column of teachers).
-- * Paying a teacher (an advance or the month's pay) records one expense and one
--   teacher_payouts row that keeps the figures and receipts it was based on, so
--   a printed voucher never changes. Voiding the expense voids the voucher.
-- =============================================================================

create table public.teacher_pay_rates (
  teacher_id uuid primary key references public.teachers (id) on delete cascade,
  percent    numeric(5, 2) not null check (percent between 0 and 100),
  updated_at timestamptz not null default now()
);
create trigger teacher_pay_rates_set_updated_at before update on public.teacher_pay_rates
  for each row execute function private.set_updated_at();

create type public.teacher_payout_kind as enum ('advance', 'salary');

create table public.teacher_payouts (
  id         uuid primary key default gen_random_uuid(),
  expense_id uuid not null unique references public.expenses (id) on delete restrict,
  teacher_id uuid not null references public.teachers (id) on delete restrict,
  -- First day of the month the pay is for.
  month      date not null check (extract(day from month) = 1),
  kind       public.teacher_payout_kind not null,
  -- Snapshot when the voucher was written.
  collected  numeric(14, 0) not null,
  percent    numeric(5, 2) not null,
  gross      numeric(14, 0) not null,
  paid_before numeric(14, 0) not null,
  lines      jsonb not null default '[]',
  note       text check (char_length(note) <= 300),
  created_at timestamptz not null default now()
);
create index teacher_payouts_teacher_month_idx on public.teacher_payouts (teacher_id, month);

-- -----------------------------------------------------------------------------
-- Tuition received, with the lead teacher of the class it was paid for.
-- Security invoker: the reader sees only payments they may read.
-- -----------------------------------------------------------------------------
create view public.teacher_tuition_lines with (security_invoker = true) as
select p.id as payment_id, p.receipt_number, p.paid_on, date_trunc('month', p.paid_on)::date as month, p.amount,
       s.full_name as student_name, i.description, taught.class_code, taught.teacher_id
from public.payments p
join public.invoices i on i.id = p.invoice_id
join public.student_tuitions t on t.id = i.student_tuition_id
join public.tuition_plans tp on tp.id = t.plan_id
join public.students s on s.id = p.student_id
-- One class per payment, so money is never counted for two teachers.
cross join lateral (
  select c.code as class_code, m.teacher_id
  from public.enrollments e
  join public.classes c on c.id = e.class_id and c.course_id = tp.course_id
  join public.class_members m on m.class_id = c.id and m.member_role = 'lead_teacher'
  where e.student_id = p.student_id
  order by (e.enrolled_on <= p.paid_on) desc, e.enrolled_on desc, c.code
  limit 1
) taught
where p.status = 'completed' and i.revenue_category = 'teaching';

-- -----------------------------------------------------------------------------
-- Recording a payment to a teacher
-- -----------------------------------------------------------------------------
create or replace function private.save_teacher_payout(
  target_teacher uuid, target_month date, payout_kind public.teacher_payout_kind, payout_amount numeric,
  payout_date date, payout_method public.payment_method, payout_note text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  teacher_name text;
  pay_month date := date_trunc('month', target_month)::date;
  rate numeric(5, 2);
  total numeric(14, 0);
  due numeric(14, 0);
  before numeric(14, 0);
  month_lines jsonb;
  new_expense uuid;
  new_payout uuid;
begin
  -- Two payouts for one teacher are recorded one after the other.
  select full_name into teacher_name from public.teachers where id = target_teacher and deleted_at is null for update;
  if not found then
    raise exception 'Teacher not found.' using errcode = 'P0002';
  end if;
  select percent into rate from public.teacher_pay_rates where teacher_id = target_teacher;
  if not found then
    raise exception 'Set the teacher''s share first.' using errcode = '22023';
  end if;
  if payout_amount is null or payout_amount <= 0 then
    raise exception 'Enter an amount above zero.' using errcode = '22023';
  end if;

  select coalesce(sum(l.amount), 0),
         coalesce(jsonb_agg(jsonb_build_object('receipt', l.receipt_number, 'date', l.paid_on, 'student', l.student_name,
           'class', l.class_code, 'description', l.description, 'amount', l.amount) order by l.paid_on, l.receipt_number), '[]')
    into total, month_lines
  from public.teacher_tuition_lines l
  where l.teacher_id = target_teacher and l.month = pay_month;
  due := round(total * rate / 100);

  select coalesce(sum(e.amount), 0) into before
  from public.teacher_payouts o join public.expenses e on e.id = o.expense_id and e.status = 'completed'
  where o.teacher_id = target_teacher and o.month = pay_month;

  if payout_kind = 'salary' and payout_amount > due - before then
    raise exception 'This is more than what is left to pay for the month.' using errcode = '22023';
  end if;

  insert into public.expenses (voucher_number, spent_on, category, description, payee, amount, method)
  values ('', payout_date, 'salary',
    case payout_kind when 'advance' then 'Ứng thù lao giảng dạy tháng ' else 'Thù lao giảng dạy tháng ' end || to_char(pay_month, 'FMMM/YYYY'),
    teacher_name, payout_amount, payout_method)
  returning id into new_expense;

  insert into public.teacher_payouts (expense_id, teacher_id, month, kind, collected, percent, gross, paid_before, lines, note)
  values (new_expense, target_teacher, pay_month, payout_kind, total, rate, due, before,
    case payout_kind when 'salary' then month_lines else '[]' end, nullif(btrim(payout_note), ''))
  returning id into new_payout;
  return new_payout;
end;
$$;

create or replace function public.record_teacher_payout(
  target_teacher uuid, target_month date, payout_kind public.teacher_payout_kind, payout_amount numeric,
  payout_date date, payout_method public.payment_method, payout_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.has_permission('finance.write') then
    raise exception 'You do not have permission to do this.' using errcode = '42501';
  end if;
  return private.save_teacher_payout(target_teacher, target_month, payout_kind, payout_amount, payout_date, payout_method, payout_note);
end;
$$;

-- -----------------------------------------------------------------------------
-- Row level security
-- -----------------------------------------------------------------------------
alter table public.teacher_pay_rates enable row level security;
alter table public.teacher_payouts enable row level security;

create policy teacher_pay_rates_select on public.teacher_pay_rates for select to authenticated
  using ((select private.has_permission('finance.read')));
create policy teacher_pay_rates_insert on public.teacher_pay_rates for insert to authenticated
  with check ((select private.has_permission('finance.write')));
create policy teacher_pay_rates_update on public.teacher_pay_rates for update to authenticated
  using ((select private.has_permission('finance.write'))) with check ((select private.has_permission('finance.write')));
create policy teacher_payouts_select on public.teacher_payouts for select to authenticated
  using ((select private.has_permission('finance.read')));

revoke delete on public.teacher_pay_rates from authenticated;
revoke insert, update, delete on public.teacher_payouts from authenticated;
revoke insert, update, delete on public.teacher_tuition_lines from authenticated;
revoke all on public.teacher_pay_rates, public.teacher_payouts, public.teacher_tuition_lines from anon;
grant select on public.teacher_tuition_lines to authenticated;

revoke all on function public.record_teacher_payout(uuid, date, public.teacher_payout_kind, numeric, date, public.payment_method, text) from public, anon;
grant execute on function public.record_teacher_payout(uuid, date, public.teacher_payout_kind, numeric, date, public.payment_method, text) to authenticated;
-- Only the checked wrapper above and the database owner may call this one.
revoke all on function private.save_teacher_payout(uuid, date, public.teacher_payout_kind, numeric, date, public.payment_method, text) from public, anon, authenticated;
