-- Formatting of exam texts after publishing (docs/ARCHITECTURE.md §47).
--
-- The questions of a published test are frozen. Bold, italics, underlining and
-- line breaks are not part of what is asked, so an editor may still put them
-- right: an update passes when the text without formatting stays the same.

-- Text without <b>, <i>, <u>, with every run of spaces and line breaks as one space.
create or replace function private.plain_text(value text)
returns text
language sql
immutable
set search_path = ''
as $$
  select normalize(btrim(regexp_replace(regexp_replace(coalesce(value, ''), '</?[biu]>', '', 'g'), '\s+', ' ', 'g')), nfc);
$$;

-- A question's content with its texts (also those in lists) made plain.
create or replace function private.plain_content(content jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select coalesce(jsonb_object_agg(f.key, case jsonb_typeof(f.value)
    when 'string' then to_jsonb(private.plain_text(f.value #>> '{}'))
    when 'array' then (
      select coalesce(jsonb_agg(case when jsonb_typeof(e.item) = 'string' then to_jsonb(private.plain_text(e.item #>> '{}')) else e.item end order by e.n), '[]'::jsonb)
      from jsonb_array_elements(f.value) with ordinality e(item, n))
    else f.value end), '{}'::jsonb)
  from jsonb_each(coalesce(content, '{}'::jsonb)) f;
$$;
revoke all on function private.plain_text(text) from public, anon, authenticated;
revoke all on function private.plain_content(jsonb) from public, anon, authenticated;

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
  if tg_op = 'UPDATE' and new.test_id <> old.test_id then
    raise exception 'Questions cannot move to another test.' using errcode = '22023';
  end if;
  -- Recordings, pictures and formatting may change at any time.
  if tg_op = 'UPDATE'
     and (new.id, new.position, private.plain_text(new.title), private.plain_text(new.instructions), private.plain_text(new.passage))
     is not distinct from (old.id, old.position, private.plain_text(old.title), private.plain_text(old.instructions), private.plain_text(old.passage)) then
    return new;
  end if;
  if exists (select 1 from public.tests t where t.id = target and t.status <> 'draft') then
    raise exception 'Questions can only change while the test is a draft.' using errcode = '22023';
  end if;
  return coalesce(new, old);
end;
$$;

create or replace function private.guard_test_questions()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  target uuid;
begin
  if tg_table_name = 'test_question_keys' then
    select q.test_id into target from public.test_questions q
    where q.id = coalesce(new.test_question_id, old.test_question_id);
  else
    target := coalesce(new.test_id, old.test_id);
    if tg_op = 'UPDATE' then
      if new.test_id <> old.test_id then
        raise exception 'Questions cannot move to another test.' using errcode = '22023';
      end if;
      if to_jsonb(new) - 'prompt' - 'content' = to_jsonb(old) - 'prompt' - 'content'
         and private.plain_text(new.prompt) = private.plain_text(old.prompt)
         and private.plain_content(new.content) = private.plain_content(old.content) then
        return new;
      end if;
    end if;
  end if;
  if target is not null and exists (select 1 from public.tests t where t.id = target and t.status <> 'draft') then
    raise exception 'Questions can only change while the test is a draft.' using errcode = '22023';
  end if;
  return coalesce(new, old);
end;
$$;

-- Puts formatting back into a test's texts in one go; row level security and
-- the guards above decide what may change. Returns how many rows changed.
--   sections:  [{id, passage}]    questions: [{id, prompt, content}]
create or replace function public.restore_test_format(target_test_id uuid, sections jsonb, questions jsonb)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  changed integer;
  total integer := 0;
begin
  update public.test_sections s set passage = x.passage
  from jsonb_to_recordset(sections) x(id uuid, passage text)
  where s.id = x.id and s.test_id = target_test_id and s.passage is distinct from x.passage;
  get diagnostics changed = row_count;
  total := total + changed;
  update public.test_questions q set prompt = x.prompt, content = x.content
  from jsonb_to_recordset(questions) x(id uuid, prompt text, content jsonb)
  where q.id = x.id and q.test_id = target_test_id and (q.prompt, q.content) is distinct from (x.prompt, x.content);
  get diagnostics changed = row_count;
  return total + changed;
end;
$$;
revoke all on function public.restore_test_format(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.restore_test_format(uuid, jsonb, jsonb) to authenticated;
