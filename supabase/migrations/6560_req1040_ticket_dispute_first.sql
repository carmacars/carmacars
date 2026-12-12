-- 6560 (REQ-1040): every parking, toll and traffic ticket is disputed first, and paid only when the dispute is lost.
-- The owner (Dec 12): "they shouldn't just be paying it instantly. They should dispute every single one. And since an agent will
-- be doing this job, make sure there's a flow of getting all that done. And all of the links are easily provided."
-- The flow, in order: 1 dispute with the issuer, 2 tie the notice to its booking, 3 the issuer decides (won: closed, nobody pays;
-- lost: 4 an Admin To do to pay it, money out is only prepared), 5 charge the renter (the deposit first, the rest on the invoice).
-- This adds, on toll_tickets: dispute_stage (to_file, filed, won, lost), the issuer's reference and the decision.
--   * A new notice starts at to_file with a finance To do (ticket_dispute). Open notices get the same (backfill).
--   * app.dispute_toll_ticket files the dispute, or records its outcome (won closes it, lost opens the Admin To do ticket_pay).
--   * Paying the issuer, CarmaCars paying, billing an Owner and charging a renter all refuse until the dispute is lost.
--   * app.ticket_flow gives the steps and every direct link (issuer, notice, booking, deposit review, invoice) to the pages
--     and to the connector (list_tolls rows carry it, dispute_ticket writes the stages).
-- No applied migration is edited: functions are wrapped (_pre6560) or patched (the patch refuses when its text is missing).
set local check_function_bodies = off;

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;
-- patches every function whose source holds the text (a door function may have been wrapped since it was written)
create function pg_temp.patch_all(p_old text, p_new text) returns integer
language plpgsql as $$
declare r record; n integer := 0;
begin
  for r in select p.oid::regprocedure as sig, pg_get_functiondef(p.oid) as def from pg_proc p join pg_namespace s on s.oid = p.pronamespace
            where s.nspname = 'app' and position(p_old in p.prosrc) > 0 loop
    execute replace(r.def, p_old, p_new); n := n + 1;
  end loop;
  if n = 0 then raise exception '6560: the text to change was not found: %', left(p_old, 160); end if;
  return n;
end $$;

-- ================================================================ 1. the columns and the setting
alter table toll_tickets
  add column if not exists dispute_stage text check (dispute_stage in ('to_file', 'filed', 'won', 'lost')),
  add column if not exists dispute_reference text,
  add column if not exists dispute_decided_at timestamptz,
  add column if not exists dispute_decided_by uuid references users (id),
  add column if not exists dispute_decision_note text;
comment on column toll_tickets.dispute_stage is 'REQ-1040: to_file (dispute it first), filed (with the issuer), won (closed), lost (now it is paid and charged). Null: an old notice, never disputed.';
create index if not exists toll_tickets_dispute_idx on toll_tickets (dispute_stage) where dispute_stage in ('to_file', 'filed');

alter table program_settings add column if not exists toll_dispute_first boolean not null default true;
comment on column program_settings.toll_dispute_first is 'REQ-1040: every new toll, parking or traffic ticket starts at "dispute it first"; it is paid and charged only when the dispute is lost.';

-- ================================================================ 2. the To dos
insert into task_rules (task_type, queue, title, priority, due_kind, due_amount, procedure_no, completion_rule, description) values
  ('ticket_dispute', 'finance', 'Dispute a toll or ticket before anyone pays', 'high', 'business_days', 2, 11, null,
   'Open the notice: it lists the issuer''s page, the booking and the steps. File the dispute with the issuer, then press Dispute and enter the reference. Never pay first.'),
  ('ticket_pay', 'admin', 'Pay a ticket (the dispute was lost)', 'high', 'business_days', 1, 11, null,
   'The issuer kept the notice. Pay it on the issuer''s page (a card is never typed by an agent), then press Paid the authority with the reference. The renter is charged from the deposit first.')
on conflict (task_type) do nothing;

-- a new notice starts at "dispute it first"
create function app.toll_dispute_stage_default() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if new.dispute_stage is null and new.status in ('logged', 'matched') and new.paid_by_company_at is null and coalesce((app.settings()).toll_dispute_first, true) then
    new.dispute_stage := 'to_file';
  end if;
  return new;
end $$;
revoke all on function app.toll_dispute_stage_default() from public, anon, authenticated;
grant execute on function app.toll_dispute_stage_default() to service_role;
create trigger toll_tickets_dispute_stage before insert on toll_tickets for each row execute function app.toll_dispute_stage_default();

create function app.toll_dispute_task() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  perform app.raise_task(p_type => 'ticket_dispute', p_queue => 'finance',
      p_title => left(format('Dispute %s %s for plate %s before paying', case when new.kind = 'toll_invoice' then 'toll' else 'ticket' end,
                             coalesce(new.notice_number, 'notice'), coalesce(new.plate, 'unknown')), 200),
      p_detail => left(format('%s, $%s, %s. Dispute it with the issuer first. Never pay it before the dispute is lost. Open the notice for the issuer''s page and the booking.',
                              coalesce(new.authority, 'Issuer not read'), to_char(new.amount_cents / 100.0, 'FM999990.00'), to_char(new.occurred_at at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI')), 2000),
      p_booking => new.booking_id, p_vehicle => new.vehicle_id, p_related_table => 'toll_tickets', p_related_id => new.id,
      p_due_at => app.local_midnight(greatest(app.today(), least(app.add_business_days(app.today(), 2), coalesce(new.due_on - 3, app.add_business_days(app.today(), 2)))) + 1),
      p_dedupe => 'ticket_dispute:' || new.id);
  return null;
end $$;
revoke all on function app.toll_dispute_task() from public, anon, authenticated;
grant execute on function app.toll_dispute_task() to service_role;
create trigger toll_tickets_dispute_task after insert or update of dispute_stage on toll_tickets
  for each row when (new.dispute_stage = 'to_file') execute function app.toll_dispute_task();

-- ================================================================ 3. file the dispute, record the outcome
create function app.dispute_toll_ticket(p_id uuid, p_by uuid, p_reason text, p_stage text default 'filed', p_reference text default null, p_note text default null)
returns void language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  t toll_tickets;
  v_stage text := coalesce(nullif(btrim(p_stage), ''), 'filed');
begin
  if not app.user_runs_finance(p_by) then
    raise exception 'Finance or an Admin disputes a notice' using errcode = '42501';
  end if;
  select * into t from toll_tickets where id = p_id for update;
  if t.id is null then raise exception 'Toll or ticket % not found', p_id; end if;
  if t.status in ('closed', 'company_paid', 'charged') then raise exception 'This notice cannot be disputed now' using errcode = '23514'; end if;
  if v_stage = 'filed' then
    if btrim(coalesce(p_reason, '')) = '' then raise exception 'Give the reason for the dispute' using errcode = '22023'; end if;
    if coalesce(t.dispute_stage, 'to_file') not in ('to_file', 'filed') then raise exception 'The dispute was already decided (%)', t.dispute_stage using errcode = '23514'; end if;
    update toll_tickets set status = 'disputed', dispute_stage = 'filed', dispute_reason = p_reason, disputed_at = coalesce(disputed_at, now()),
                            dispute_reference = coalesce(nullif(btrim(p_reference), ''), dispute_reference)
     where id = p_id;
    update tasks set status = 'done', completed_at = now(), completed_by = p_by, completion_note = 'Dispute filed'
     where related_table = 'toll_tickets' and related_id = p_id and task_type = 'ticket_dispute' and status in ('open', 'in_progress', 'waiting');
  elsif v_stage in ('won', 'lost') then
    if t.dispute_stage is distinct from 'filed' then raise exception 'File the dispute first (the notice is at %)', coalesce(t.dispute_stage, 'no dispute') using errcode = '23514'; end if;
    if btrim(coalesce(p_note, p_reason, '')) = '' then raise exception 'Give the issuer''s decision in a few words' using errcode = '22023'; end if;
    if v_stage = 'won' then
      update toll_tickets set status = 'closed', closed_reason = 'Dispute won: ' || coalesce(nullif(btrim(p_note), ''), btrim(p_reason)), closed_at = now(),
                              dispute_stage = 'won', dispute_decided_at = now(), dispute_decided_by = p_by, dispute_decision_note = coalesce(nullif(btrim(p_note), ''), btrim(p_reason))
       where id = p_id;
      update tasks set status = 'cancelled', completed_at = now(), completed_by = p_by, completion_note = 'Dispute won'
       where related_table = 'toll_tickets' and related_id = p_id and status in ('open', 'in_progress', 'waiting');
    else
      update toll_tickets set status = case when matched_to = 'unmatched' then 'logged' else 'matched' end,
                              dispute_stage = 'lost', dispute_decided_at = now(), dispute_decided_by = p_by, dispute_decision_note = coalesce(nullif(btrim(p_note), ''), btrim(p_reason))
       where id = p_id;
      perform app.raise_task(p_type => 'ticket_pay', p_queue => 'admin',
          p_title => left(format('Pay %s %s, $%s: the dispute was lost', case when t.kind = 'toll_invoice' then 'toll' else 'ticket' end,
                                 coalesce(t.notice_number, 'notice'), to_char(t.amount_cents / 100.0, 'FM999990.00')), 200),
          p_detail => left(format('%s kept the notice (%s). Pay it on the issuer''s page, then press Paid the authority on the notice with the payment reference. Open the notice for the links.',
                                  coalesce(t.authority, 'The issuer'), coalesce(nullif(btrim(p_note), ''), btrim(p_reason))), 2000),
          p_booking => t.booking_id, p_vehicle => t.vehicle_id, p_related_table => 'toll_tickets', p_related_id => p_id,
          p_due_at => app.local_midnight(greatest(app.today(), coalesce(t.due_on - 2, app.add_business_days(app.today(), 1))) + 1),
          p_dedupe => 'ticket_pay:' || p_id, p_created_by => p_by);
    end if;
  else
    raise exception 'The stage is filed, won or lost' using errcode = '22023';
  end if;
end $$;
select pg_temp.copy_grants('app.dispute_toll_ticket(uuid, uuid, text, text, text, text)'::regprocedure, 'app.dispute_toll_ticket(uuid, uuid, text)'::regprocedure);
drop function app.dispute_toll_ticket(uuid, uuid, text);

-- the door passes the stage, the issuer's reference and the decision note
select pg_temp.patch_all($o$perform app.dispute_toll_ticket((p_ ->> 'id')::uuid, p_admin, p_ ->> 'reason');$o$,
  $n$perform app.dispute_toll_ticket((p_ ->> 'id')::uuid, p_admin, p_ ->> 'reason', p_ ->> 'stage', p_ ->> 'reference', p_ ->> 'note');$n$);

-- ================================================================ 4. nothing is paid or charged before the dispute is lost
create function app.toll_dispute_open(p_id uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce((select dispute_stage in ('to_file', 'filed', 'won') from toll_tickets where id = p_id), false)
$$;
revoke all on function app.toll_dispute_open(uuid) from public, anon, authenticated;
grant execute on function app.toll_dispute_open(uuid) to service_role;

alter function app.record_toll_authority_payment(uuid, uuid, text, timestamptz) rename to record_toll_authority_payment_pre6560;
create function app.record_toll_authority_payment(p_id uuid, p_by uuid, p_reference text, p_paid_at timestamptz default now()) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if app.toll_dispute_open(p_id) then raise exception 'Dispute this notice first: it is paid only after the dispute is lost' using errcode = '23514'; end if;
  perform app.record_toll_authority_payment_pre6560(p_id, p_by, p_reference, p_paid_at);
end $$;
select pg_temp.copy_grants('app.record_toll_authority_payment(uuid, uuid, text, timestamptz)'::regprocedure, 'app.record_toll_authority_payment_pre6560(uuid, uuid, text, timestamptz)'::regprocedure);

alter function app.mark_toll_company_paid(uuid, uuid, text, timestamptz, text) rename to mark_toll_company_paid_pre6560;
create function app.mark_toll_company_paid(p_id uuid, p_by uuid, p_reference text default null, p_paid_at timestamptz default now(), p_note text default null) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if app.toll_dispute_open(p_id) then raise exception 'Dispute this notice first: it is paid only after the dispute is lost' using errcode = '23514'; end if;
  perform app.mark_toll_company_paid_pre6560(p_id, p_by, p_reference, p_paid_at, p_note);
end $$;
select pg_temp.copy_grants('app.mark_toll_company_paid(uuid, uuid, text, timestamptz, text)'::regprocedure, 'app.mark_toll_company_paid_pre6560(uuid, uuid, text, timestamptz, text)'::regprocedure);

alter function app.bill_toll_to_owner(uuid, uuid) rename to bill_toll_to_owner_pre6560;
create function app.bill_toll_to_owner(p_id uuid, p_by uuid) returns uuid
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if app.toll_dispute_open(p_id) then raise exception 'Dispute this notice first: it is billed only after the dispute is lost' using errcode = '23514'; end if;
  return app.bill_toll_to_owner_pre6560(p_id, p_by);
end $$;
select pg_temp.copy_grants('app.bill_toll_to_owner(uuid, uuid)'::regprocedure, 'app.bill_toll_to_owner_pre6560(uuid, uuid)'::regprocedure);

-- a charge skips every notice still in dispute and says so, the rest go through as before
alter function app.charge_toll_ticket(uuid[], uuid, timestamptz) rename to charge_toll_ticket_pre6560;
create function app.charge_toll_ticket(p_ids uuid[], p_by uuid, p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_ok uuid[] := array(select i from unnest(p_ids) i where not app.toll_dispute_open(i));
  v_out jsonb := '[]'::jsonb;
  v_id uuid;
begin
  if cardinality(v_ok) > 0 then v_out := app.charge_toll_ticket_pre6560(v_ok, p_by, p_now); end if;
  foreach v_id in array array(select i from unnest(p_ids) i where app.toll_dispute_open(i)) loop
    v_out := v_out || jsonb_build_object('ids', jsonb_build_array(v_id), 'result', 'failed', 'reason', 'Dispute this notice first: the renter is charged only after the dispute is lost');
  end loop;
  return v_out;
end $$;
select pg_temp.copy_grants('app.charge_toll_ticket(uuid[], uuid, timestamptz)'::regprocedure, 'app.charge_toll_ticket_pre6560(uuid[], uuid, timestamptz)'::regprocedure);

-- ================================================================ 5. the flow: steps and every direct link
create function app.ticket_flow(p_id uuid, p_prefix text default '/admin') returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  t toll_tickets;
  b bookings;
  s program_settings := app.settings();
  pre text := case when p_prefix = '/staff' then '/staff' else '/admin' end;
  v_place jsonb;
  v_links jsonb := '[]'::jsonb;
  v_url text;
  v_label text;
  v_stage text;
  v_dep bigint;
  v_matched boolean;
  v_pay boolean;
  v_charge boolean;
  v_next text;
  v_steps jsonb;
begin
  select * into t from toll_tickets where id = p_id;
  if t.id is null then return null; end if;
  if t.booking_id is not null then select * into b from bookings where id = t.booking_id; end if;
  v_stage := t.dispute_stage;
  v_matched := t.matched_to <> 'unmatched';

  -- the issuer's page: a 407 toll goes to the 407 account, a ticket to its place on the list (the longest place key found in the issuer's name)
  if t.kind = 'toll_invoice' or lower(coalesce(t.authority, '')) like '%407%' then
    v_url := s.deposit_review_toll_url; v_label := '407 ETR account (statements, trips and disputes)';
  else
    select x into v_place from jsonb_array_elements(s.deposit_review_ticket_places) x
     where lower(coalesce(t.authority, '')) like '%' || lower(split_part(x ->> 'key', '_', 1)) || '%'
     order by length(x ->> 'key') desc limit 1;
    if v_place is not null then v_url := v_place ->> 'url'; v_label := format('%s: the issuer''s page to dispute or pay', v_place ->> 'name'); end if;
  end if;
  if v_url is not null then v_links := v_links || jsonb_build_array(jsonb_build_object('key', 'issuer', 'label', v_label, 'url', v_url, 'external', true, 'step', 1)); end if;
  if v_url is null then v_links := v_links || jsonb_build_array(jsonb_build_object('key', 'places', 'label', 'Issuer not recognised: pick it from the list of ticket places', 'url', pre || '/deposit-reviews', 'external', false, 'step', 1)); end if;
  v_links := v_links || jsonb_build_array(jsonb_build_object('key', 'notice_page', 'label', 'This notice (steps and buttons)', 'url', pre || '/tolls/' || t.id, 'external', false, 'step', 1));
  if t.document_id is not null and pre = '/admin' then
    v_links := v_links || jsonb_build_array(jsonb_build_object('key', 'notice', 'label', 'The notice itself (the picture or PDF to attach)', 'url', pre || '/documents/' || t.document_id, 'external', false, 'step', 1));
  end if;
  if b.id is not null then
    v_links := v_links
      || jsonb_build_array(jsonb_build_object('key', 'booking', 'label', format('Booking %s: the rental and who drove', b.booking_number), 'url', pre || '/bookings/' || b.booking_number, 'external', false, 'step', 2))
      || jsonb_build_array(jsonb_build_object('key', 'deposit', 'label', format('Booking %s, Money tab: the deposit and the invoice', b.booking_number), 'url', pre || '/bookings/' || b.booking_number || '?tab=money', 'external', false, 'step', 5))
      || jsonb_build_array(jsonb_build_object('key', 'deposit_review', 'label', format('Booking %s deposit review (tolls and tickets before release)', b.booking_number), 'url', pre || '/bookings/' || b.booking_number || '/deposit-review', 'external', false, 'step', 5));
    select d.amount_cents - d.applied_cents - d.released_cents into v_dep from deposits d where d.booking_id = b.id and d.status in ('held', 'captured');
  end if;

  v_pay := v_stage = 'lost' and t.paid_by_company_at is null and t.status <> 'closed';
  v_charge := coalesce(v_stage, 'lost') = 'lost' and t.matched_to = 'renter' and t.status = 'matched' and t.amount_line_item_id is null;
  v_next := case
    when t.status = 'closed' then 'Closed. Nothing to pay.'
    when v_stage = 'to_file' then 'Dispute it with the issuer (step 1). Never pay first.'
    when v_stage = 'filed' then 'Wait for the issuer''s decision, then press Won or Lost.'
    when v_stage = 'lost' and t.paid_by_company_at is null then 'Dispute lost: an Admin pays the issuer (To do), then presses Paid the authority.'
    when v_charge then 'Charge the renter: the deposit is used first, the rest goes on the invoice.'
    when not v_matched then 'Match it to a booking (step 2).'
    else 'Nothing more to do.' end;
  v_steps := jsonb_build_array(
    jsonb_build_object('n', 1, 'label', 'Dispute with the issuer', 'state', case when v_stage in ('filed', 'won', 'lost') then 'done' when v_stage = 'to_file' then 'current' else 'skipped' end),
    jsonb_build_object('n', 2, 'label', 'Tie it to its booking', 'state', case when v_matched then 'done' else 'todo' end),
    jsonb_build_object('n', 3, 'label', 'The issuer decides', 'state', case when v_stage in ('won', 'lost') then 'done' when v_stage = 'filed' then 'current' else 'waiting' end),
    jsonb_build_object('n', 4, 'label', 'Pay it (only if lost; an Admin To do)', 'state', case when t.paid_by_company_at is not null then 'done' when v_stage = 'won' then 'skipped' when v_pay then 'current' else 'waiting' end),
    jsonb_build_object('n', 5, 'label', 'Take it from the deposit, bill the rest', 'state', case when t.amount_line_item_id is not null then 'done' when v_stage = 'won' then 'skipped' when v_charge then 'current' else 'waiting' end));
  return jsonb_build_object('stage', v_stage, 'next_step', v_next, 'steps', v_steps, 'links', v_links, 'can_file', t.status not in ('closed', 'company_paid', 'charged') and coalesce(v_stage, 'to_file') in ('to_file', 'filed'),
    'can_decide', v_stage = 'filed', 'can_pay', v_pay, 'can_charge', v_charge, 'deposit_left_cents', v_dep, 'reference', t.dispute_reference);
end $$;
revoke all on function app.ticket_flow(uuid, text) from public, anon, authenticated;
grant execute on function app.ticket_flow(uuid, text) to service_role;

-- the notice read (portal pages) and the connector's list_tolls rows carry the flow
select pg_temp.patch_all($o$'statement', (select to_jsonb(s) from booking_statements s where s.id = t.booking_statement_id))$o$,
  $n$'statement', (select to_jsonb(s) from booking_statements s where s.id = t.booking_statement_id), 'flow', app.ticket_flow(t.id, p_ ->> 'prefix'))$n$);

alter function app.api_row(text, uuid) rename to api_row_pre6560;
create function app.api_row(p_tool text, p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if p_tool = 'list_tolls' then
    return app.api_row_pre6560(p_tool, p_id) || jsonb_build_object('dispute_stage', (select dispute_stage from toll_tickets where id = p_id), 'flow', app.ticket_flow(p_id, '/admin'));
  end if;
  return app.api_row_pre6560(p_tool, p_id);
end $$;
select pg_temp.copy_grants('app.api_row(text, uuid)'::regprocedure, 'app.api_row_pre6560(text, uuid)'::regprocedure);

-- the connector's dispute_ticket write is the tolls page's Dispute door action
alter function app.api_action(text) rename to api_action_pre6560;
create function app.api_action(p_tool text) returns jsonb
language sql immutable as $$
  select case p_tool
    when 'dispute_ticket' then '{"call":"admin_do","name":"toll_dispute","target":"toll"}'::jsonb
    else app.api_action_pre6560(p_tool) end
$$;

-- ================================================================ 6. open notices start at "dispute it first"
update toll_tickets set dispute_stage = 'filed' where status = 'disputed' and dispute_stage is null;
update toll_tickets set dispute_stage = 'to_file'
 where dispute_stage is null and status in ('logged', 'matched') and paid_by_company_at is null and amount_line_item_id is null;

select set_config('app.settings_gen', gen_random_uuid()::text, true);
