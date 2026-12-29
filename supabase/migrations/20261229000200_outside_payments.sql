-- =============================================================================
-- Tuition paid outside the website (cash at the desk, a bank transfer...).
--
-- One entry by staff: either spread over the student's open invoices, oldest
-- first, or for something that has no invoice yet (the invoice is made and
-- settled together). Every part is an ordinary payment through
-- record_payment, so receipts, debts, revenue and tax need nothing extra.
-- =============================================================================
create or replace function public.record_outside_payment(
  target_student_id uuid,
  paid_amount numeric,
  payment_date date,
  payment_method public.payment_method,
  invoice_ids uuid[] default '{}',
  charge_description text default null,
  reference text default null,
  payment_notes text default null
)
returns uuid[]
language plpgsql
security invoker
set search_path = ''
as $$
declare
  open_invoice record;
  chosen uuid[] := array(select distinct unnest(coalesce(invoice_ids, '{}')));
  rest numeric := paid_amount;
  part numeric;
  found_invoices integer := 0;
  new_invoice uuid;
  made uuid[] := '{}';
begin
  if not private.has_permission('payments.write') then
    raise exception 'You do not have permission to record payments.' using errcode = '42501';
  end if;
  if paid_amount is null or paid_amount <= 0 or paid_amount <> trunc(paid_amount) then
    raise exception 'Enter an amount above zero.' using errcode = '22023';
  end if;

  if cardinality(chosen) = 0 then
    if not private.has_permission('tuition.write') then
      raise exception 'You do not have permission to manage tuition.' using errcode = '42501';
    end if;
    if coalesce(btrim(charge_description), '') = '' then
      raise exception 'Say what the payment is for.' using errcode = '22023';
    end if;
    if payment_date > private.academy_today() then
      raise exception 'The payment date cannot be in the future.' using errcode = '22023';
    end if;
    insert into public.invoices (student_id, description, amount, issue_date, due_date, revenue_category)
    values (target_student_id, btrim(charge_description), paid_amount, payment_date, payment_date, 'teaching')
    returning id into new_invoice;
    return array[public.record_payment(new_invoice, paid_amount, payment_date, payment_method, reference, payment_notes)];
  end if;

  for open_invoice in
    select b.id, b.remaining from public.invoice_balances b
    where b.id = any (chosen) and b.student_id = target_student_id and b.remaining > 0
    order by b.due_date, b.invoice_number
  loop
    found_invoices := found_invoices + 1;
    part := least(rest, open_invoice.remaining);
    if part > 0 then
      made := made || public.record_payment(open_invoice.id, part, payment_date, payment_method, reference, payment_notes);
      rest := rest - part;
    end if;
  end loop;
  if found_invoices <> cardinality(chosen) then
    raise exception 'These invoices have changed. Reload the page and try again.' using errcode = '22023';
  end if;
  if rest > 0 then
    raise exception 'The amount is more than what is left to pay on the chosen invoices.' using errcode = '22023';
  end if;
  return made;
end;
$$;

revoke all on function public.record_outside_payment(uuid, numeric, date, public.payment_method, uuid[], text, text, text) from public, anon;
grant execute on function public.record_outside_payment(uuid, numeric, date, public.payment_method, uuid[], text, text, text) to authenticated;
