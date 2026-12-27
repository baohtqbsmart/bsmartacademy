-- =============================================================================
-- Tuition follow-up: transfer details, "I have paid" claims, reminders and the
-- learning pause for students whose tuition stays unpaid.
--
-- A student whose oldest unpaid invoice is `pause_after_months` past its due
-- date loses the learning permissions (classes, homework, tests, English,
-- online lessons, library, progress) until it is paid. They can still sign in,
-- see and pay their tuition, read announcements and ask for help. The rule is
-- applied inside has_permission(), so pages, policies, RPCs and file access all
-- follow it; nothing has to run on a schedule.
--
-- Families get warning first: never before `pause_from`, and an extension can
-- be given per student. A reported transfer holds the pause for 3 days while
-- staff check the bank account.
-- =============================================================================

create table public.tuition_settings (
  id                 boolean primary key default true check (id),
  pause_enabled      boolean not null default true,
  pause_after_months integer not null default 2 check (pause_after_months between 1 and 12),
  -- Families are never cut off without notice when the rule is introduced.
  pause_from         date not null default (private.academy_today() + 14),
  bank_bin           text check (bank_bin ~ '^\d{6}$'),
  bank_name          text check (char_length(bank_name) <= 100),
  bank_account       text check (bank_account ~ '^[A-Za-z0-9]{4,19}$'),
  bank_holder        text check (char_length(bank_holder) <= 100),
  updated_at         timestamptz not null default now()
);

comment on column public.tuition_settings.bank_bin is 'NAPAS bank code used in the VietQR transfer code.';

insert into public.tuition_settings (id) values (true);

create trigger tuition_settings_set_updated_at before update on public.tuition_settings
  for each row execute function private.set_updated_at();

create table public.tuition_extensions (
  id              uuid primary key default gen_random_uuid(),
  student_id      uuid not null references public.students (id) on delete cascade,
  extended_until  date not null,
  reason          text not null check (btrim(reason) <> '' and char_length(reason) <= 300),
  created_by      uuid references public.profiles (id) on delete set null default auth.uid(),
  created_by_name text not null default '',
  created_at      timestamptz not null default now()
);

create index tuition_extensions_student_idx on public.tuition_extensions (student_id, extended_until desc);

create type public.payment_claim_status as enum ('pending', 'confirmed', 'rejected');

create table public.payment_claims (
  id             uuid primary key default gen_random_uuid(),
  invoice_id     uuid not null references public.invoices (id) on delete restrict,
  student_id     uuid not null references public.students (id) on delete restrict,
  amount         numeric(14, 0) not null check (amount > 0),
  transferred_on date not null,
  reference      text check (char_length(reference) <= 100),
  status         public.payment_claim_status not null default 'pending',
  payment_id     uuid references public.payments (id) on delete set null,
  reject_reason  text check (char_length(reject_reason) <= 300),
  created_by     uuid references public.profiles (id) on delete set null,
  reviewed_by    uuid references public.profiles (id) on delete set null,
  reviewed_at    timestamptz,
  created_at     timestamptz not null default now()
);

comment on table public.payment_claims is
  'A family says it transferred an invoice; staff confirm it against the bank account, which records the payment.';

create unique index payment_claims_one_pending_idx on public.payment_claims (invoice_id) where status = 'pending';
create index payment_claims_student_idx on public.payment_claims (student_id);
create index payment_claims_status_idx on public.payment_claims (status, created_at);

-- -----------------------------------------------------------------------------
-- When does a student's access pause?
-- -----------------------------------------------------------------------------
create or replace function private.tuition_pause_date(target_student uuid)
returns date
language sql
stable
security definer
set search_path = ''
as $$
  select case when s.pause_enabled then greatest(
      (oldest.due_date + make_interval(months => s.pause_after_months))::date,
      s.pause_from,
      (select max(e.extended_until) + 1 from public.tuition_extensions e where e.student_id = target_student)
    ) end
  from public.tuition_settings s
  cross join lateral (
    select min(i.due_date) as due_date
    from public.invoices i
    where i.student_id = target_student
      and i.status = 'open'
      and i.due_date < private.academy_today()
      and i.amount > (select coalesce(sum(p.amount), 0) from public.payments p where p.invoice_id = i.id and p.status = 'completed')
      and not exists (
        select 1 from public.payment_claims c
        where c.invoice_id = i.id and c.status = 'pending' and c.created_at > now() - interval '3 days'
      )
  ) oldest
  where oldest.due_date is not null;
$$;

create or replace function private.is_learning_paused(target_student uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(private.tuition_pause_date(target_student) <= private.academy_today(), false);
$$;

-- What a paused student loses. Everything else (tuition, announcements,
-- notifications, attendance history, dictionary, support) stays available.
create or replace function private.is_learning_permission(code text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select code in (
    'classes.read', 'assignments.read', 'submissions.write', 'tests.read', 'test_attempts.write',
    'english.read', 'english.practice', 'english.results', 'assessments.read', 'assessments.submit',
    'online.read', 'library.read', 'analytics.read'
  );
$$;

-- The caller signs in as a student whose learning is paused.
create or replace function private.caller_is_paused()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    join public.students s on s.profile_id = p.id
    where p.id = (select auth.uid()) and p.role_code = 'student' and private.is_learning_paused(s.id)
  );
$$;

-- Same checks as before (role permissions plus individual grants) and the pause.
create or replace function private.has_permission(
  required_permission text,
  required_scope public.permission_scope default 'all'
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = (select auth.uid())
      and p.is_active
      and (
        exists (
          select 1 from public.role_permissions rp
          where rp.role_code = p.role_code
            and rp.permission_code = required_permission
            and rp.scope = required_scope
        )
        or exists (
          select 1 from public.user_permissions up
          where up.profile_id = p.id
            and up.permission_code = required_permission
            and up.scope = required_scope
        )
      )
      and case when p.role_code = 'student' and private.is_learning_permission(required_permission)
               then not private.caller_is_paused() else true end
  );
$$;

create or replace function private.has_any_permission(required_permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = (select auth.uid())
      and p.is_active
      and (
        exists (select 1 from public.role_permissions rp
                where rp.role_code = p.role_code and rp.permission_code = required_permission)
        or exists (select 1 from public.user_permissions up
                   where up.profile_id = p.id and up.permission_code = required_permission)
      )
      and case when p.role_code = 'student' and private.is_learning_permission(required_permission)
               then not private.caller_is_paused() else true end
  );
$$;

create or replace function public.my_permissions()
returns table (permission_code text, scope public.permission_scope)
language sql
stable
security definer
set search_path = ''
as $$
  select grants.permission_code, grants.scope
  from public.profiles p
  cross join lateral (
    select rp.permission_code, rp.scope from public.role_permissions rp where rp.role_code = p.role_code
    union
    select up.permission_code, up.scope from public.user_permissions up where up.profile_id = p.id
  ) grants
  where p.id = (select auth.uid()) and p.is_active
    and not (private.is_learning_permission(grants.permission_code) and (select private.caller_is_paused()))
  order by grants.permission_code, grants.scope;
$$;

-- A paused student is not a member of the class for the time being, and their
-- parent does not see its meeting link either (another child's class still shows).
create or replace function private.is_class_student(target_class_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.enrollments e
    join public.classes c on c.id = e.class_id
    where e.class_id = target_class_id
      and e.student_id = private.current_student_id()
      and e.status <> 'withdrawn'
      and c.deleted_at is null
      and not private.is_learning_paused(e.student_id)
  );
$$;

create or replace function private.is_class_of_child(target_class_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.enrollments e
    join public.student_parents sp on sp.student_id = e.student_id
    join public.students s on s.id = e.student_id
    join public.classes c on c.id = e.class_id
    where e.class_id = target_class_id
      and sp.parent_id = private.current_parent_id()
      and e.status <> 'withdrawn'
      and s.deleted_at is null
      and c.deleted_at is null
      and not private.is_learning_paused(e.student_id)
  );
$$;

-- -----------------------------------------------------------------------------
-- What families and staff see
-- -----------------------------------------------------------------------------

-- One row per student of the caller (self or children) with overdue tuition.
create or replace function public.my_tuition_alerts()
returns table (student_id uuid, student_name text, overdue_amount numeric, oldest_due_date date, pause_date date, paused boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id, s.full_name, sum(b.remaining), min(b.due_date),
         private.tuition_pause_date(s.id), private.is_learning_paused(s.id)
  from public.students s
  join public.invoice_balances b on b.student_id = s.id and b.payment_status = 'overdue'
  where s.deleted_at is null
    and (s.id = private.current_student_id() or private.is_parent_of(s.id))
    and (private.has_permission('tuition.read', 'own') or private.has_permission('tuition.read', 'children'))
  group by s.id, s.full_name
  order by min(b.due_date);
$$;

-- Finance staff: everyone with overdue tuition, longest first.
create or replace function public.tuition_debtors()
returns table (
  student_id uuid, student_code text, student_name text, overdue_amount numeric, overdue_invoices bigint,
  oldest_due_date date, pause_date date, paused boolean, extended_until date,
  contact_name text, contact_phone text, last_reminded_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.has_permission('tuition.read', 'all') then
    raise exception 'You do not have permission to do this.' using errcode = '42501';
  end if;
  return query
    select s.id, s.student_code, s.full_name, sum(b.remaining), count(*), min(b.due_date),
           private.tuition_pause_date(s.id), private.is_learning_paused(s.id),
           (select max(e.extended_until) from public.tuition_extensions e
             where e.student_id = s.id and e.extended_until >= private.academy_today()),
           coalesce(contact.full_name, s.full_name), coalesce(contact.phone, s.phone),
           (select max(n.created_at) from public.notifications n
             where n.student_id = s.id and n.kind = 'tuition_due' and n.dedupe_key like 'reminder:%')
    from public.students s
    join public.invoice_balances b on b.student_id = s.id and b.payment_status = 'overdue'
    left join lateral (
      select p.full_name, p.phone from public.student_parents sp
      join public.parents p on p.id = sp.parent_id and p.deleted_at is null
      where sp.student_id = s.id
      order by sp.is_primary_contact desc, p.phone is null, p.full_name limit 1
    ) contact on true
    where s.deleted_at is null
    group by s.id, contact.full_name, contact.phone
    order by min(b.due_date), s.full_name;
end;
$$;

-- Sends an in-app reminder to the student and parents (at most one a day each).
create or replace function public.remind_tuition(target_students uuid[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  created integer := 0;
  r record;
begin
  if not private.has_permission('tuition.write') then
    raise exception 'You do not have permission to manage tuition.' using errcode = '42501';
  end if;
  for r in
    select s.id, s.full_name, sum(b.remaining) as owed, min(b.due_date) as due
    from public.students s
    join public.invoice_balances b on b.student_id = s.id and b.payment_status = 'overdue'
    where s.id = any (target_students) and s.deleted_at is null
    group by s.id
  loop
    created := created + private.notify(private.family_of(r.id), 'tuition_due', 'Tuition reminder: ' || r.full_name,
      to_char(r.owed, 'FM999G999G999G990') || ' đ due ' || to_char(r.due, 'DD/MM/YYYY'),
      '/tuition', r.id, 'reminder:' || r.id || ':' || private.academy_today());
  end loop;
  return created;
end;
$$;

create or replace function private.prepare_tuition_extension()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.created_by := (select auth.uid());
  new.created_by_name := coalesce((select full_name from public.profiles where id = (select auth.uid())), '');
  new.created_at := now();
  if new.extended_until < private.academy_today() or new.extended_until > private.academy_today() + 180 then
    raise exception 'Choose a date within the next 6 months.' using errcode = '22023';
  end if;
  perform private.audit('tuition.extended', 'student', new.student_id::text,
    coalesce((select full_name from public.students where id = new.student_id), ''),
    jsonb_build_object('until', new.extended_until, 'reason', new.reason));
  return new;
end;
$$;

create trigger tuition_extensions_prepare before insert on public.tuition_extensions
  for each row execute function private.prepare_tuition_extension();

-- -----------------------------------------------------------------------------
-- "I have transferred the money"
-- -----------------------------------------------------------------------------
create or replace function private.finance_staff()
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(distinct p.id), '{}')
  from public.profiles p
  where p.is_active and (
    exists (select 1 from public.role_permissions rp where rp.role_code = p.role_code and rp.permission_code = 'payments.write')
    or exists (select 1 from public.user_permissions up where up.profile_id = p.id and up.permission_code = 'payments.write')
  );
$$;

create or replace function public.report_transfer(target_invoice uuid, transfer_amount numeric, transfer_date date, transfer_reference text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  balance record;
  claim_id uuid;
begin
  select b.* into balance from public.invoice_balances b where b.id = target_invoice;
  if not found or not private.can_read_tuition_of(balance.student_id) then
    raise exception 'Invoice not found.' using errcode = 'P0002';
  end if;
  if balance.remaining <= 0 then
    raise exception 'This invoice is already settled.' using errcode = '22023';
  end if;
  if transfer_amount is null or transfer_amount <= 0 or transfer_amount > balance.remaining then
    raise exception 'The amount must not exceed what is still owed.' using errcode = '22023';
  end if;
  if transfer_date is null or transfer_date > private.academy_today() or transfer_date < private.academy_today() - 60 then
    raise exception 'Enter the date of the transfer (within the last 60 days).' using errcode = '22023';
  end if;
  if exists (select 1 from public.payment_claims c where c.invoice_id = target_invoice and c.status = 'pending') then
    raise exception 'This transfer has already been reported and is being checked.' using errcode = '23505';
  end if;
  -- Reports hold the pause for a while, so they cannot be repeated endlessly.
  if (select count(*) from public.payment_claims c
      where c.invoice_id = target_invoice and c.status = 'rejected' and c.reviewed_at > now() - interval '30 days') >= 2 then
    raise exception 'We could not find this transfer twice. Please contact the academy office.' using errcode = '22023';
  end if;

  insert into public.payment_claims (invoice_id, student_id, amount, transferred_on, reference, created_by)
  values (target_invoice, balance.student_id, transfer_amount, transfer_date, nullif(btrim(transfer_reference), ''), (select auth.uid()))
  returning id into claim_id;

  perform private.notify(private.finance_staff(), 'system', 'Transfer reported: ' || balance.student_name,
    balance.invoice_number || ' · ' || to_char(transfer_amount, 'FM999G999G999G990') || ' đ', '/tuition/debts', balance.student_id, 'claim:' || claim_id);
  return claim_id;
end;
$$;

create or replace function public.review_transfer(target_claim uuid, accept boolean, reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  claim public.payment_claims;
  new_payment uuid;
  number text;
begin
  if not private.has_permission('payments.write') then
    raise exception 'You do not have permission to record payments.' using errcode = '42501';
  end if;
  select * into claim from public.payment_claims where id = target_claim for update;
  if not found or claim.status <> 'pending' then
    raise exception 'This report has already been handled.' using errcode = 'P0002';
  end if;
  select invoice_number into number from public.invoices where id = claim.invoice_id;

  if accept then
    new_payment := public.record_payment(claim.invoice_id, claim.amount, claim.transferred_on, 'bank_transfer', claim.reference);
    update public.payment_claims set status = 'confirmed', payment_id = new_payment, reviewed_by = (select auth.uid()), reviewed_at = now()
    where id = claim.id;
    perform private.notify(private.family_of(claim.student_id), 'tuition_due', 'Payment received: ' || number,
      'Thank you! The receipt is on the tuition page.', '/tuition', claim.student_id, 'claim:' || claim.id || ':done');
  else
    if coalesce(btrim(reason), '') = '' then
      raise exception 'Give a reason.' using errcode = '22023';
    end if;
    update public.payment_claims set status = 'rejected', reject_reason = btrim(reason), reviewed_by = (select auth.uid()), reviewed_at = now()
    where id = claim.id;
    perform private.notify(private.family_of(claim.student_id), 'tuition_due', 'Transfer not found: ' || number,
      btrim(reason), '/tuition', claim.student_id, 'claim:' || claim.id || ':done');
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- Reminders when the app is opened: students now see their own tuition too, and
-- both get a warning in the two weeks before access pauses and when it does.
-- -----------------------------------------------------------------------------
create or replace function public.sync_my_notifications()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  created integer := 0;
  r record;
begin
  if me is null then
    return 0;
  end if;

  for r in
    with mine as (
      select s.id from public.students s where s.profile_id = me and s.deleted_at is null
      union
      select sp.student_id from public.student_parents sp
      join public.parents p on p.id = sp.parent_id and p.profile_id = me and p.deleted_at is null
      join public.students s on s.id = sp.student_id and s.deleted_at is null
    )
    select m.id as student_id, a.id, a.title, a.due_at, a.status, a.publish_at
    from mine m
    join public.enrollments e on e.student_id = m.id and e.status = 'active'
    join public.assignments a on a.class_id = e.class_id
    where private.assignment_released(a.status, a.publish_at) and a.archived_at is null
  loop
    if r.status = 'scheduled' then
      created := created + private.notify(array[me], 'new_assignment', 'New assignment: ' || r.title,
        case when r.due_at is not null then 'Due ' || to_char(r.due_at at time zone 'Asia/Ho_Chi_Minh', 'DD/MM/YYYY HH24:MI') else '' end,
        '/assignments/' || r.id, r.student_id, 'assignment:' || r.id);
    end if;
    if r.due_at between now() and now() + interval '24 hours' and not exists (
      select 1 from public.submissions s where s.assignment_id = r.id and s.student_id = r.student_id and s.status <> 'in_progress'
    ) then
      created := created + private.notify(array[me], 'homework_due', 'Due soon: ' || r.title,
        'Due ' || to_char(r.due_at at time zone 'Asia/Ho_Chi_Minh', 'DD/MM/YYYY HH24:MI') || ' and not handed in yet.',
        '/assignments/' || r.id, r.student_id, 'due:' || r.id || ':' || r.student_id);
    end if;
  end loop;

  for r in
    select b.id, b.student_id, b.invoice_number, b.due_date, b.remaining, b.payment_status
    from public.invoice_balances b
    join public.students s on s.id = b.student_id and s.deleted_at is null
    where (s.profile_id = me or exists (
        select 1 from public.student_parents sp
        join public.parents p on p.id = sp.parent_id and p.profile_id = me and p.deleted_at is null
        where sp.student_id = b.student_id))
      and b.payment_status in ('unpaid', 'partially_paid', 'overdue')
      and b.due_date <= private.academy_today() + 7
  loop
    created := created + private.notify(array[me], 'tuition_due',
      case when r.payment_status = 'overdue' then 'Tuition overdue: ' else 'Tuition due: ' end || r.invoice_number,
      to_char(r.remaining, 'FM999G999G999G990') || ' đ due ' || to_char(r.due_date, 'DD/MM/YYYY'),
      '/tuition', r.student_id, 'invoice:' || r.id || ':' || case when r.payment_status = 'overdue' then 'overdue' else 'soon' end);
  end loop;

  for r in select * from public.my_tuition_alerts() a where a.pause_date <= private.academy_today() + 14 loop
    created := created + private.notify(array[me], 'tuition_due',
      case when r.paused then 'Learning paused: ' else 'Learning will pause soon: ' end || r.student_name,
      case when r.paused then 'Pay the overdue tuition to continue.' else 'Pay before ' || to_char(r.pause_date, 'DD/MM/YYYY') || ' to keep learning.' end,
      '/tuition', r.student_id, 'pause:' || r.student_id || ':' || r.pause_date || ':' || r.paused);
  end loop;

  return created;
end;
$$;

-- -----------------------------------------------------------------------------
-- Row level security and grants
-- -----------------------------------------------------------------------------
alter table public.tuition_settings enable row level security;
alter table public.tuition_extensions enable row level security;
alter table public.payment_claims enable row level security;

-- Families need the transfer details.
create policy tuition_settings_select on public.tuition_settings for select to authenticated
  using ((select private.has_any_permission('tuition.read')));
create policy tuition_settings_update on public.tuition_settings for update to authenticated
  using ((select private.has_permission('tuition.write'))) with check ((select private.has_permission('tuition.write')));

create policy tuition_extensions_select on public.tuition_extensions for select to authenticated
  using ((select private.has_permission('tuition.read', 'all')));
create policy tuition_extensions_insert on public.tuition_extensions for insert to authenticated
  with check ((select private.has_permission('tuition.write')));

create policy payment_claims_select on public.payment_claims for select to authenticated
  using (private.can_read_tuition_of(student_id));

create or replace function private.audit_tuition_settings()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.audit('tuition.settings_changed', 'tuition_settings', null, coalesce(new.bank_account, ''),
    jsonb_build_object('pause_enabled', new.pause_enabled, 'pause_after_months', new.pause_after_months, 'pause_from', new.pause_from));
  return null;
end;
$$;
create trigger audit_tuition_settings after update on public.tuition_settings
  for each row execute function private.audit_tuition_settings();

revoke insert, delete on public.tuition_settings from authenticated;
revoke update, delete on public.tuition_extensions from authenticated;
revoke insert, update, delete on public.payment_claims from authenticated;
revoke all on public.tuition_settings, public.tuition_extensions, public.payment_claims from anon;

revoke all on function public.my_tuition_alerts(), public.tuition_debtors(), public.remind_tuition(uuid[]),
  public.report_transfer(uuid, numeric, date, text), public.review_transfer(uuid, boolean, text) from public, anon;
grant execute on function public.my_tuition_alerts(), public.tuition_debtors(), public.remind_tuition(uuid[]),
  public.report_transfer(uuid, numeric, date, text), public.review_transfer(uuid, boolean, text) to authenticated;

revoke all on all functions in schema private from public, anon;
grant execute on all functions in schema private to authenticated;
grant execute on function private.is_public_object(text), private.is_public_target(uuid, uuid) to anon;

-- Invoice text is read by families and printed in the tax ledgers, so it is
-- written in Vietnamese ("đợt 1/9"). Otherwise unchanged from 20260928000200.
create or replace function public.assign_tuition(
  target_student_id uuid,
  target_plan_id uuid,
  first_due_date date,
  discount_rule_ids uuid[] default '{}',
  manual_discount numeric default 0,
  manual_discount_label text default null
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  plan record;
  rule record;
  tuition_id uuid;
  discount numeric(14, 0) := 0;
  final_amount numeric(14, 0);
  installments integer;
  step_months integer;
  base numeric(14, 0);
  due date;
  applied_rules integer := 0;
begin
  if not private.has_permission('tuition.write') then
    raise exception 'You do not have permission to manage tuition.' using errcode = '42501';
  end if;
  if manual_discount < 0 then
    raise exception 'Discounts cannot be negative.' using errcode = '22023';
  end if;

  select p.*, c.name as course_name into plan
  from public.tuition_plans p join public.courses c on c.id = p.course_id
  where p.id = target_plan_id and p.deleted_at is null and p.is_active;
  if not found then
    raise exception 'Choose an active tuition plan.' using errcode = '22023';
  end if;

  discount_rule_ids := array(select distinct unnest(coalesce(discount_rule_ids, '{}')));

  -- Validate and total the discounts first, so the tuition row is written once
  -- with its final discount (tuition rows are never updated afterwards).
  for rule in
    select * from public.tuition_discount_rules r where r.id = any (discount_rule_ids)
  loop
    if not rule.is_active or (rule.plan_id is not null and rule.plan_id <> plan.id) then
      raise exception 'Discount "%" cannot be used with this plan.', rule.name using errcode = '22023';
    end if;
    discount := discount + case rule.kind when 'percent' then round(plan.amount * rule.value / 100) else rule.value end;
    applied_rules := applied_rules + 1;
  end loop;
  if applied_rules <> cardinality(discount_rule_ids) then
    raise exception 'Unknown discount rule.' using errcode = '22023';
  end if;
  -- Discounts never exceed the price.
  discount := least(discount + round(manual_discount), plan.amount);
  final_amount := plan.amount - discount;

  insert into public.student_tuitions (
    student_id, plan_id, plan_name, course_name, original_amount, discount_amount, start_date, created_by
  )
  values (
    target_student_id, plan.id, plan.name, plan.course_name, plan.amount, discount, first_due_date, (select auth.uid())
  )
  returning id into tuition_id;

  insert into public.student_tuition_discounts (student_tuition_id, rule_id, label, amount)
  select tuition_id, r.id, r.name,
         case r.kind when 'percent' then round(plan.amount * r.value / 100) else r.value end
  from public.tuition_discount_rules r where r.id = any (discount_rule_ids);

  if manual_discount > 0 then
    insert into public.student_tuition_discounts (student_tuition_id, label, amount)
    values (tuition_id, coalesce(nullif(btrim(manual_discount_label), ''), 'Manual discount'), round(manual_discount));
  end if;

  if final_amount = 0 then
    return tuition_id;
  end if;

  installments := case plan.payment_schedule
    when 'one_time' then 1
    when 'monthly' then plan.duration_months
    else ceil(plan.duration_months / 3.0)::integer
  end;
  step_months := case plan.payment_schedule when 'quarterly' then 3 else 1 end;
  -- Equal installments rounded down to 1,000 ₫; the last one takes the rest.
  base := floor(final_amount / installments / 1000) * 1000;

  for i in 1..installments loop
    due := (first_due_date + make_interval(months => (i - 1) * step_months))::date;
    insert into public.invoices (student_id, student_tuition_id, description, amount, issue_date, due_date)
    values (
      target_student_id,
      tuition_id,
      case when installments = 1 then plan.name
           else plan.name || ' – đợt ' || i || '/' || installments end,
      case when i < installments then base else final_amount - base * (installments - 1) end,
      least(private.academy_today(), due),
      due
    );
  end loop;

  return tuition_id;
end;
$$;
