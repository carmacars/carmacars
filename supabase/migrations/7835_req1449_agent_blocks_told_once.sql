-- 7835 (REQ-1449, owner Dec 26 2026: "If the agents are running into blocks, then I should be finding out about this so that we can fix it").
--   1. A run that hands back says what stopped it (agent_escalations.block); an older or silent one is read from its words.
--   2. The 8 pm WhatsApp summary lists each new kind of block once per role: what it is, what happens now, and whether it is the owner's.
--      The same kind is told again only after a week without it.
--   3. A booking read through the connector shows the deposit that is really held, so Finance no longer hands it back unseen.
set local check_function_bodies = off;

alter table agent_escalations add column block text;
alter table agent_escalations add constraint agent_escalations_block_check check (length(block) <= 40);
comment on column agent_escalations.block is '7835 (REQ-1449): what stopped the run, a code of app.agent_block_kinds().';

create table agent_blocks (
  role text not null,
  code text not null,
  first_at timestamptz not null,
  last_at timestamptz not null,
  told_at timestamptz,
  primary key (role, code)
);
alter table agent_blocks enable row level security;
revoke all on agent_blocks from public, anon, authenticated;
grant select, insert, update, delete on agent_blocks to service_role;
create policy admin_all on agent_blocks to authenticated using (app.is_admin()) with check (app.is_admin());
create trigger audit_agent_blocks after insert or delete or update on agent_blocks for each row execute function app.audit_row();
comment on table agent_blocks is '7835 (REQ-1449): each kind of block the role agents met, and when the owners were told.';

create function app.agent_block_kinds() returns table (code text, label text, doing text, words text, sort integer)
language sql immutable set search_path to 'public', 'app', 'pg_temp' as $$
  values
    ('money_out', 'Money going out (deposit, refund, payout)', 'Yours: check it and press it in Admin, To do.', '(deposit|refund|payout|release)[^.]{0,60}(admin|person|approv|release|prepared)|request(ed)? a refund', 1),
    ('money_off', 'A customer asks for money off or a waived charge', 'Yours: say yes or no.', '\m(waive|waiver|discount|credit)\M', 2),
    ('owner_account', 'It needs a sign-in or payment only you have', 'Yours.', '(your|owner''s) (account|sign-in|card)|log ?in only', 3),
    ('records_differ', 'Two of our records disagree', 'We correct the record.', '(disagree|mismatch|(do|does) not match|differs? from|counted twice)', 4),
    ('tool_missing', 'A step the agent has no tool for', 'We build it.', '(no tool|not in my tools|my tools|refused|not allowed for an agent|could not read|cannot see)', 5),
    ('car_not_recorded', 'A pickup or return nobody recorded', 'The field person on the job records it in the app.', '(odometer|reading|photos?|not recorded|record (it|the (pickup|return)))', 6),
    ('nobody_on_shift', 'A job with nobody to take it', 'Yours or your partner''s: plan the shift.', '(nobody|no one) (is )?on (a )?shift', 7),
    ('licence', 'A licence or ID that a person must check', 'Staff check it.', '\m(licen[cs]e|id check|id review)\M', 8),
    ('damage', 'Damage, an accident or an insurer', 'Staff handle it by phone.', '\m(damage|accident|insurer|claim|tow)\M', 9),
    ('upset', 'An angry customer or legal words', 'Read it: a person answers.', '\m(lawyer|legal|police|angry|upset|chargeback)\M', 10),
    ('texts_off', 'A text could not be sent', 'We check the phone service.', '(texts are paused|cannot be texted|could not be texted|opted out)', 11),
    ('other', 'Something else', 'It is on the Agent desk.', null, 12)
$$;
revoke all on function app.agent_block_kinds() from public, anon, authenticated;
grant execute on function app.agent_block_kinds() to service_role;

/* the code the agent gave when it is a known one, else the first kind whose words are in the outcome */
create function app.agent_block_code(p_block text, p_outcome text) returns text
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select coalesce((select k.code from app.agent_block_kinds() k where k.code = p_block and k.code <> 'other'),
                  (select k.code from app.agent_block_kinds() k where k.words is not null and coalesce(p_outcome, '') ~* k.words order by k.sort limit 1), 'other')
$$;
revoke all on function app.agent_block_code(text, text) from public, anon, authenticated;
grant execute on function app.agent_block_code(text, text) to service_role;

/* The new kinds of block as text, each told once; null when there is none. At most 8: the rest are told the next evening. Two days are
   read, so what came after yesterday's summary counts too. */
create function app.agent_blocks_new(p_now timestamptz) returns text
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare v text;
begin
  insert into agent_blocks as b (role, code, first_at, last_at)
  select e.role, app.agent_block_code(e.block, e.outcome), min(e.finished_at), max(e.finished_at)
    from agent_escalations e where e.status in ('handed_back', 'failed') and e.finished_at >= p_now - interval '2 days' group by 1, 2
  on conflict (role, code) do update set
    told_at = case when b.last_at < excluded.first_at - interval '7 days' then null else b.told_at end,
    last_at = greatest(b.last_at, excluded.last_at);
  with fresh as (
    select b.role, b.code, k.label, k.doing, k.sort,
           (select greatest(count(*), 1) from agent_escalations e where e.role = b.role and e.status in ('handed_back', 'failed') and e.finished_at >= p_now - interval '2 days'
               and app.agent_block_code(e.block, e.outcome) = b.code) as n
      from agent_blocks b join app.agent_block_kinds() k on k.code = b.code
     where b.told_at is null and b.last_at >= p_now - interval '7 days' order by k.sort, b.role limit 8),
  told as (update agent_blocks b set told_at = p_now from fresh f where b.role = f.role and b.code = f.code returning b.role)
  select string_agg(format('- %s, %s: %s time%s. %s', (select r.label from agent_roles r where r.role = f.role), f.label, f.n, case when f.n = 1 then '' else 's' end, f.doing), E'\n' order by f.sort, f.role)
    into v from fresh f where (select count(*) from told) >= 0;
  return v;
end $$;
revoke all on function app.agent_blocks_new(timestamptz) from public, anon, authenticated;
grant execute on function app.agent_blocks_new(timestamptz) to service_role;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then
    raise exception '7835: the text to change is not in % exactly once: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;

create or replace function app.agent_wa_digest(p_now timestamptz default now()) returns void
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare
  v_day date := (p_now at time zone 'America/Toronto')::date;
  v_from timestamptz := v_day::timestamp at time zone 'America/Toronto';
  v_body text; v_new text; c agent_wa_contacts;
begin
  if extract(hour from p_now at time zone 'America/Toronto') < 20 then return; end if;
  if not exists (select 1 from agent_wa_contacts where active) then return; end if;
  -- the poster asks every minute: the summary of a day is made once
  if exists (select 1 from agent_wa_outbox where ref like 'day:' || v_day || ':%') then return; end if;
  select format(E'CarmaCars agents today: %s customer and owner messages answered, %s To do''s done, %s daily rounds, %s handed to a person, %s failed. Waiting now: %s.',
           count(*) filter (where source in ('inbox', 'chat', 'auto_reply') and status = 'done' and finished_at >= v_from),
           count(*) filter (where source = 'todo' and status = 'done' and finished_at >= v_from),
           count(*) filter (where source = 'routine' and status = 'done' and finished_at >= v_from),
           count(*) filter (where status = 'handed_back' and finished_at >= v_from),
           count(*) filter (where status = 'failed' and finished_at >= v_from),
           count(*) filter (where status in ('queued', 'running')))
    into v_body from agent_escalations where created_at >= v_from - interval '14 days';
  v_new := app.agent_blocks_new(p_now);
  v_body := v_body || case when v_new is null then E'\nNo new kind of block today.' else E'\nNew blocks:\n' || v_new end
            || E'\nEach one is on the Agent desk: carmacars.ca/admin/agents';
  for c in select * from agent_wa_contacts where active loop
    perform app.agent_wa_put(c.phone, v_body, 'day:' || v_day || ':' || c.id, null);
  end loop;
end $$;

-- 1. what stopped the run, given by the agent with its result
select pg_temp.patch_fn('app.agent_op_pre7393(text,text,jsonb,text)'::regprocedure,
  $q$'^[0-9a-f-]{36}$' then
    begin$q$,
  $q$'^[0-9a-f-]{36}$' then
    update agent_escalations set block = app.agent_block_code(p_args ->> 'block', outcome)   -- 7835
     where id = (p_args ->> 'id')::uuid and status in ('handed_back', 'failed');
    begin$q$);

-- 3. the deposit that is held, not only the one the booking asks for
select pg_temp.patch_fn('app.api_booking_row(uuid)'::regprocedure,
  $q$'main_driver_needed', app.primary_ontario_needed(p_id))$q$,
  $q$'main_driver_needed', app.primary_ontario_needed(p_id),
           'deposit_recorded', (select jsonb_build_object('status', x.status, 'amount_cents', x.amount_cents, 'method', x.method) from deposits x where x.booking_id = p_id))$q$);

-- 4. a renter who stopped our texts in their account gets none from a reply either (the number's own STOP was the only check)
select pg_temp.patch_fn('app.api_msg_reply_pre7333(uuid,jsonb)'::regprocedure,
  $q$    if v_number is null then raise exception 'No phone number to text$q$,
  $q$    if k = 'r' and exists (select 1 from renters x where x.id = v_id and x.sms_opt_out_at is not null) then
      raise exception 'This renter stopped our texts: reply in the portal' using errcode = '23514';
    end if;
    if v_number is null then raise exception 'No phone number to text$q$);

-- 5. no deposit goes back before its car is checked for tickets and tolls: an agent prepares no release until that check is recorded
select pg_temp.patch_fn('app.api_call_pre1873(text,text,jsonb,text)'::regprocedure,
  $q$        if v_door ->> 'kind' = 'deposit_release' then perform app.deposit_release_ask_check$q$,
  $q$        if v_door ->> 'kind' = 'deposit_release' and exists (select 1 from agent_roles ar where ar.user_id = k.user_id)
           and not exists (select 1 from deposit_reviews dr where dr.booking_id = v_b.id and dr.finance_done_at is not null) then
          raise exception 'The ticket and toll check of this car is not recorded yet (list_deposit_reviews, finance_done_at): prepare no release before it' using errcode = '23514';
        end if;
        if v_door ->> 'kind' = 'deposit_release' then perform app.deposit_release_ask_check$q$);

-- 6. an owner invoice taken from a payout in full closes its To dos, like one that is paid. Only "paid" and "void" did, so Finance held
--    17 invoices as unpaid that had nothing left to collect. The nightly tidy closes the ones left from before.
create or replace function app.owner_invoice_tasks_close() returns trigger
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
begin
  if new.status is not distinct from old.status then return null; end if;
  if new.status in ('void', 'paid', 'deducted') then
    update tasks set status = case when new.status = 'void' then 'cancelled' else 'done' end,
           completed_at = case when new.status = 'void' then completed_at else now() end,
           completion_note = coalesce(completion_note, case new.status when 'void' then 'The invoice was voided' when 'paid' then 'The invoice is paid'
                                                            else 'The invoice was deducted from the payout in full' end)
     where related_id = new.id and task_type in ('collect_upfront', 'debit_failed', 'arrears', 'owner_card_charge') and status in ('open', 'in_progress', 'waiting');
  end if;
  return null;
end $$;
select pg_temp.patch_fn('app.job_task_hygiene_pre0325(timestamptz)'::regprocedure,
  $q$  update tasks t set status = case when i.status = 'paid' then 'done' else 'cancelled' end,
         completed_at = case when i.status = 'paid' then p_now else t.completed_at end,
         completion_note = coalesce(t.completion_note, case when i.status = 'paid' then 'The invoice is paid' else 'The invoice was voided' end)$q$,
  $q$  update tasks t set status = case when i.status = 'void' then 'cancelled' else 'done' end,
         completed_at = case when i.status = 'void' then t.completed_at else p_now end,
         completion_note = coalesce(t.completion_note, case i.status when 'void' then 'The invoice was voided' when 'paid' then 'The invoice is paid'
                                                                     else 'The invoice was deducted from the payout in full' end)$q$);
select pg_temp.patch_fn('app.job_task_hygiene_pre0325(timestamptz)'::regprocedure,
  $q$and i.status in ('void', 'paid');$q$, $q$and i.status in ('void', 'paid', 'deducted');$q$);
