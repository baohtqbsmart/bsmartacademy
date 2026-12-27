-- =============================================================================
-- Expenses and household-business tax (hộ kinh doanh).
--
-- * Expenses are vouchers: never edited or deleted, only voided with a reason.
-- * Invoices carry a revenue category, because teaching, goods and other
--   services are taxed differently.
-- * tax_settings holds one row of rules per tax year. The figures below follow
--   the rules published up to December 2026 (Decree 68/2026/ND-CP as amended by
--   141/2026/ND-CP, Decree 398/2026/ND-CP, Law 33/2026/QH16 from 2027);
--   administrators edit them when the rules change, no release is needed.
-- The app only prepares figures; filing stays with the owner.
-- =============================================================================

insert into public.permissions (code, description) values
  ('finance.read',  'View expenses, profit and the tax report'),
  ('finance.write', 'Record and void expenses, edit tax settings');

insert into public.role_permissions (role_code, permission_code, scope)
select r.code, p.code, 'all'
from (values ('super_admin'), ('admin')) as r (code)
cross join (values ('finance.read'), ('finance.write')) as p (code);

-- -----------------------------------------------------------------------------
-- Revenue category
-- -----------------------------------------------------------------------------
create type public.revenue_category as enum ('teaching', 'goods', 'other_service');

alter table public.invoices add column revenue_category public.revenue_category not null default 'teaching';

comment on column public.invoices.revenue_category is
  'teaching: tuition; goods: books and materials sold; other_service: anything else. Drives the tax report.';

-- -----------------------------------------------------------------------------
-- Expenses (categories follow the cost lines of ledger S2c-HKD, Circular 152/2025)
-- -----------------------------------------------------------------------------
create type public.expense_category as enum ('materials', 'salary', 'depreciation', 'services', 'interest', 'other');

create sequence public.expense_number_seq;

create table public.expenses (
  id               uuid primary key default gen_random_uuid(),
  voucher_number   text not null unique,
  spent_on         date not null,
  category         public.expense_category not null,
  description      text not null check (btrim(description) <> '' and char_length(description) <= 300),
  payee            text check (char_length(payee) <= 150),
  amount           numeric(14, 0) not null check (amount > 0),
  method           public.payment_method not null,
  document_number  text check (char_length(document_number) <= 100),
  status           public.payment_status not null default 'completed',
  recorded_by      uuid references public.profiles (id) on delete set null,
  recorded_by_name text not null default '',
  void_reason      text,
  voided_at        timestamptz,
  created_at       timestamptz not null default now(),
  check (status = 'completed' or (voided_at is not null and void_reason is not null))
);

comment on column public.expenses.document_number is 'Invoice or receipt number; without one the cost is not deductible.';

create index expenses_spent_on_idx on public.expenses (spent_on);

create or replace function private.prepare_expense()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.spent_on > private.academy_today() then
    raise exception 'The expense date cannot be in the future.' using errcode = '22023';
  end if;
  new.voucher_number := 'PC' || to_char(new.spent_on, 'YYYY') || '-' || lpad(nextval('public.expense_number_seq')::text, 5, '0');
  new.status := 'completed';
  new.void_reason := null;
  new.voided_at := null;
  new.created_at := now();
  new.recorded_by := (select auth.uid());
  new.recorded_by_name := coalesce((select full_name from public.profiles where id = (select auth.uid())), '');
  return new;
end;
$$;

create trigger expenses_prepare before insert on public.expenses
  for each row execute function private.prepare_expense();

create or replace function public.void_expense(target_expense uuid, reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  voided public.expenses;
begin
  if not private.has_permission('finance.write') then
    raise exception 'You do not have permission to do this.' using errcode = '42501';
  end if;
  if coalesce(btrim(reason), '') = '' then
    raise exception 'Give a reason.' using errcode = '22023';
  end if;
  update public.expenses set status = 'voided', voided_at = now(), void_reason = btrim(reason)
  where id = target_expense and status = 'completed'
  returning * into voided;
  if not found then
    raise exception 'Expense not found or already voided.' using errcode = 'P0002';
  end if;
  perform private.audit('expense.voided', 'expense', voided.id::text, voided.voucher_number,
    jsonb_build_object('amount', voided.amount, 'reason', voided.void_reason));
end;
$$;

-- -----------------------------------------------------------------------------
-- Business details printed on the ledgers
-- -----------------------------------------------------------------------------
create table public.business_profile (
  id            boolean primary key default true check (id),
  business_name text check (char_length(business_name) <= 200),
  owner_name    text check (char_length(owner_name) <= 120),
  tax_code      text check (tax_code ~ '^[0-9-]{10,14}$'),
  address       text check (char_length(address) <= 300),
  updated_at    timestamptz not null default now()
);
insert into public.business_profile (id) values (true);
create trigger business_profile_set_updated_at before update on public.business_profile
  for each row execute function private.set_updated_at();

-- -----------------------------------------------------------------------------
-- Tax rules per year (percent values: 2 means 2%)
-- -----------------------------------------------------------------------------
create table public.tax_settings (
  year                 integer primary key check (year between 2026 and 2100),
  exempt_threshold     numeric(14, 0) not null check (exempt_threshold >= 0),
  -- Above this the revenue method is no longer allowed.
  revenue_method_max   numeric(14, 0) not null,
  vat_teaching         numeric(5, 2) not null check (vat_teaching between 0 and 100),
  vat_goods            numeric(5, 2) not null check (vat_goods between 0 and 100),
  vat_other_service    numeric(5, 2) not null check (vat_other_service between 0 and 100),
  pit_teaching         numeric(5, 2) not null check (pit_teaching between 0 and 100),
  pit_goods            numeric(5, 2) not null check (pit_goods between 0 and 100),
  pit_other_service    numeric(5, 2) not null check (pit_other_service between 0 and 100),
  -- Income method: rate by yearly revenue.
  income_low_max       numeric(14, 0) not null,
  income_mid_max       numeric(14, 0) not null,
  income_rate_low      numeric(5, 2) not null check (income_rate_low between 0 and 100),
  income_rate_mid      numeric(5, 2) not null check (income_rate_mid between 0 and 100),
  income_rate_high     numeric(5, 2) not null check (income_rate_high between 0 and 100),
  pit_reduction        numeric(5, 2) not null default 0 check (pit_reduction between 0 and 100),
  pit_reduction_max    numeric(14, 0) not null default 0,
  -- Costs from this amount must be paid by transfer to be deductible.
  cashless_from        numeric(14, 0) not null,
  method               text not null default 'revenue' check (method in ('revenue', 'income')),
  -- billed: when the tuition falls due (accrual); collected: when money arrives.
  basis                text not null default 'billed' check (basis in ('billed', 'collected')),
  legal_basis          text not null default '' check (char_length(legal_basis) <= 1000),
  updated_at           timestamptz not null default now(),
  check (income_low_max <= income_mid_max)
);
create trigger tax_settings_set_updated_at before update on public.tax_settings
  for each row execute function private.set_updated_at();

insert into public.tax_settings (
  year, exempt_threshold, revenue_method_max, vat_teaching, vat_goods, vat_other_service,
  pit_teaching, pit_goods, pit_other_service, income_low_max, income_mid_max,
  income_rate_low, income_rate_mid, income_rate_high, pit_reduction, pit_reduction_max, cashless_from, legal_basis
) values
  (2026, 1000000000, 3000000000, 0, 1, 5, 2, 0.5, 2, 3000000000, 50000000000, 15, 17, 20, 30, 10000000000, 5000000,
   'Luật Thuế TNCN 109/2025/QH15; Luật Thuế GTGT 48/2024/QH15 (Điều 5: dạy học không chịu thuế GTGT); Nghị định 68/2026/NĐ-CP, sửa đổi bởi Nghị định 141/2026/NĐ-CP; Nghị định 398/2026/NĐ-CP (giảm 30% thuế TNCN); Thông tư 152/2025/TT-BTC (sổ kế toán); Thông tư 18/2026/TT-BTC, sửa đổi bởi Thông tư 50/2026/TT-BTC (hồ sơ thuế).'),
  (2027, 1000000000, 10000000000, 0, 1, 5, 2, 0.5, 2, 3000000000, 50000000000, 15, 17, 20, 30, 10000000000, 5000000,
   'Như năm 2026; Luật 33/2026/QH16 nâng mức được chọn cách tính theo doanh thu lên 10 tỷ đồng từ kỳ tính thuế 2027.');

create or replace function private.audit_tax_settings()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.audit('tax.settings_changed', 'tax_settings', new.year::text, new.year::text, to_jsonb(new) - 'legal_basis');
  return null;
end;
$$;
create trigger audit_tax_settings after insert or update on public.tax_settings
  for each row execute function private.audit_tax_settings();

-- -----------------------------------------------------------------------------
-- Revenue lines of a period, on either basis (security invoker: RLS applies)
-- -----------------------------------------------------------------------------
create view public.revenue_entries with (security_invoker = true) as
select 'billed'::text as basis, i.due_date as entry_date, i.invoice_number as document, i.description,
       i.revenue_category, i.amount, s.full_name as student_name
from public.invoices i left join public.students s on s.id = i.student_id
where i.status = 'open'
union all
select 'collected', p.paid_on, p.receipt_number, i.description, i.revenue_category, p.amount, s.full_name
from public.payments p
join public.invoices i on i.id = p.invoice_id
left join public.students s on s.id = p.student_id
where p.status = 'completed';

-- -----------------------------------------------------------------------------
-- Row level security
-- -----------------------------------------------------------------------------
alter table public.expenses enable row level security;
alter table public.business_profile enable row level security;
alter table public.tax_settings enable row level security;

create policy expenses_select on public.expenses for select to authenticated
  using ((select private.has_permission('finance.read')));
create policy expenses_insert on public.expenses for insert to authenticated
  with check ((select private.has_permission('finance.write')));

create policy business_profile_select on public.business_profile for select to authenticated
  using ((select private.has_permission('finance.read')));
create policy business_profile_update on public.business_profile for update to authenticated
  using ((select private.has_permission('finance.write'))) with check ((select private.has_permission('finance.write')));

create policy tax_settings_select on public.tax_settings for select to authenticated
  using ((select private.has_permission('finance.read')));
create policy tax_settings_insert on public.tax_settings for insert to authenticated
  with check ((select private.has_permission('finance.write')));
create policy tax_settings_update on public.tax_settings for update to authenticated
  using ((select private.has_permission('finance.write'))) with check ((select private.has_permission('finance.write')));

revoke update, delete on public.expenses from authenticated;
revoke insert, delete on public.business_profile from authenticated;
revoke delete on public.tax_settings from authenticated;
revoke all on public.expenses, public.business_profile, public.tax_settings, public.revenue_entries from anon;
revoke insert, update, delete on public.revenue_entries from authenticated;
grant select on public.revenue_entries to authenticated;

revoke all on function public.void_expense(uuid, text) from public, anon;
grant execute on function public.void_expense(uuid, text) to authenticated;

revoke all on all functions in schema private from public, anon;
grant execute on all functions in schema private to authenticated;
grant execute on function private.is_public_object(text), private.is_public_target(uuid, uuid) to anon;
