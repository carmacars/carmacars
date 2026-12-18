-- 7296 (REQ-1219, Abbas Dec 18 2026): finance actively checks 407 and every ticket place, pays the fines, disputes them
-- SOMETIMES, and bills them against the renter's deposit, charging the renter when there is no deposit; km overage and gas
-- do the same by themselves.
-- What stood in the way (live, Dec 18): REQ-1040 (6560) put every notice at "dispute it first". 38 notices (all 407 ETR
-- tolls on renters' bookings) and 25 Finance dispute To dos sat there from Dec 12: nothing could be paid or charged. The
-- return charges (km, fuel, late, cleaning, keys) are worked out at the return (0130) but wait for a person to issue the
-- statement, and 40 deposit reviews were never started.
-- Now:
--   1. Dispute only with grounds (app.ticket_dispute_grounds): the plate is not one of our cars, or the same charge is
--      already on another notice. Any other notice is "not_disputed": an Admin To do pays the issuer (money out is only
--      prepared; one To do per 407 statement) and the renter is charged at once. Finance can still dispute any notice.
--   2. app.job_recover_charges, hourly 8 am to 9 pm Toronto (pg_cron): re-grades notices still waiting to be filed, opens the
--      pay To dos, charges every confirmed renter match (the deposit first, the rest stays owed and the deposit guard sends
--      the pay link), and bills the return charges a day after the return (the return report confirmed by itself when
--      nothing new is damaged and the readings are there; a person confirms it otherwise). It never releases a deposit
--      (settle_deposit "apply_only"). Anything that does not go through is a Finance To do with the reason.
--   3. The job acts as the system: app.user_runs_finance and app.user_runs_fleet accept no user only inside a server job
--      that set app.system_job (never from a browser session).
--   4. The Finance agent gets the deposit check sweep (407 account and every ticket place), each notice with grounds to
--      dispute, and each charge that did not go through, as its own work (agent_escalations source "todo").
-- Setting: program_settings.recover_charges_auto (on). No applied migration is edited.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7296: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;
create function pg_temp.patch_all(p_old text, p_new text) returns integer
language plpgsql as $$
declare r record; n integer := 0;
begin
  for r in select p.oid::regprocedure as sig, pg_get_functiondef(p.oid) as def from pg_proc p join pg_namespace s on s.oid = p.pronamespace
            where s.nspname = 'app' and position(p_old in p.prosrc) > 0 loop
    execute replace(r.def, p_old, p_new); n := n + 1;
  end loop;
  if n = 0 then raise exception '7296: the text to change was not found: %', left(p_old, 160); end if;
  return n;
end $$;

-- ================================================================ 1. the system acts only inside a server job
create or replace function app.system_job_on() returns boolean
language sql stable as $$ select coalesce(current_setting('app.system_job', true), '') = 'on' and not app.from_browser() $$;
revoke all on function app.system_job_on() from public, anon, authenticated;
grant execute on function app.system_job_on() to service_role;

create or replace function app.user_runs_finance(p_user uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.user_is_admin(p_user) or app.user_va_has(p_user, 'finance') or (p_user is null and app.system_job_on())
$$;
create or replace function app.user_runs_fleet(p_user uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.user_is_admin(p_user) or app.user_va_has(p_user, 'fleet') or (p_user is null and app.system_job_on())
$$;

-- ================================================================ 2. dispute only with grounds
alter table toll_tickets drop constraint if exists toll_tickets_dispute_stage_check;
alter table toll_tickets add constraint toll_tickets_dispute_stage_check check (dispute_stage in ('to_file', 'filed', 'won', 'lost', 'not_disputed'));
comment on column toll_tickets.dispute_stage is 'REQ-1040/1219: to_file (grounds to dispute), filed (with the issuer), won (closed), lost (paid and charged), not_disputed (no grounds: paid and charged at once). Null: an old notice.';
comment on column program_settings.toll_dispute_first is 'REQ-1040/1219: a new notice with grounds to dispute (app.ticket_dispute_grounds) starts at "dispute it first"; one without is paid and charged at once. Off: no notice is disputed by itself.';
alter table program_settings add column if not exists recover_charges_auto boolean not null default true;
comment on column program_settings.recover_charges_auto is 'REQ-1219: app.job_recover_charges charges confirmed tolls and tickets and the return charges by itself (the deposit first, then the pay link), opens the pay To dos and feeds the Finance agent.';

-- the grounds to dispute a notice, in words; null: none (it is paid and charged)
create or replace function app.ticket_dispute_grounds(t toll_tickets) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case
    when t.vehicle_id is null then 'The plate on the notice is not one of our cars'
    when exists (select 1 from toll_tickets o
                  where o.id <> t.id and o.vehicle_id = t.vehicle_id and o.kind = t.kind and o.amount_cents = t.amount_cents
                    and abs(extract(epoch from o.occurred_at - t.occurred_at)) <= 300 and o.status <> 'closed' and t.kind <> 'toll_invoice'
                    and (o.created_at < t.created_at or (o.created_at = t.created_at and o.id < t.id)))
      then 'The same charge is already on notice ' || coalesce((select o.notice_number from toll_tickets o
                  where o.id <> t.id and o.vehicle_id = t.vehicle_id and o.kind = t.kind and o.amount_cents = t.amount_cents
                    and abs(extract(epoch from o.occurred_at - t.occurred_at)) <= 300 and o.status <> 'closed' and t.kind <> 'toll_invoice'
                    and (o.created_at < t.created_at or (o.created_at = t.created_at and o.id < t.id))
                  order by o.created_at limit 1), 'another notice')
  end
$$;
revoke all on function app.ticket_dispute_grounds(toll_tickets) from public, anon, authenticated;
grant execute on function app.ticket_dispute_grounds(toll_tickets) to service_role;

create or replace function app.toll_dispute_stage_default() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if new.dispute_stage is null and new.status in ('logged', 'matched') and new.paid_by_company_at is null and coalesce((app.settings()).toll_dispute_first, true) then
    new.dispute_stage := case when app.ticket_dispute_grounds(new) is not null then 'to_file' else 'not_disputed' end;
  end if;
  return new;
end $$;

-- the dispute To do says why it is disputed
create or replace function app.toll_dispute_task() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  perform app.raise_task(p_type => 'ticket_dispute', p_queue => 'finance',
      p_title => left(format('Dispute %s %s for plate %s', case when new.kind = 'toll_invoice' then 'toll' else 'ticket' end,
                             coalesce(new.notice_number, 'notice'), coalesce(new.plate, 'unknown')), 200),
      p_detail => left(format('%s, $%s, %s. Grounds: %s. Dispute it with the issuer before anyone pays it. Open the notice for the issuer''s page and the booking.',
                              coalesce(new.authority, 'Issuer not read'), to_char(new.amount_cents / 100.0, 'FM999990.00'), to_char(new.occurred_at at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI'),
                              coalesce(app.ticket_dispute_grounds(new), 'a person chose to dispute it')), 2000),
      p_booking => new.booking_id, p_vehicle => new.vehicle_id, p_related_table => 'toll_tickets', p_related_id => new.id,
      p_due_at => app.local_midnight(greatest(app.today(), least(app.add_business_days(app.today(), 2), coalesce(new.due_on - 3, app.add_business_days(app.today(), 2)))) + 1),
      p_dedupe => 'ticket_dispute:' || new.id);
  return null;
end $$;

-- Finance may still dispute a notice that had no grounds by itself
select pg_temp.patch_fn('app.dispute_toll_ticket(uuid, uuid, text, text, text, text)'::regprocedure,
  $o$if coalesce(t.dispute_stage, 'to_file') not in ('to_file', 'filed') then$o$,
  $n$if coalesce(t.dispute_stage, 'to_file') not in ('to_file', 'filed', 'not_disputed') then$n$);

-- the steps: a notice with no grounds is paid (Admin To do) and charged at once
select pg_temp.patch_fn('app.ticket_flow(uuid, text)'::regprocedure,
  $o$v_pay := v_stage = 'lost' and$o$, $n$v_pay := v_stage in ('lost', 'not_disputed') and$n$);
select pg_temp.patch_fn('app.ticket_flow(uuid, text)'::regprocedure,
  $o$v_charge := coalesce(v_stage, 'lost') = 'lost' and$o$, $n$v_charge := coalesce(v_stage, 'lost') in ('lost', 'not_disputed') and$n$);
select pg_temp.patch_fn('app.ticket_flow(uuid, text)'::regprocedure,
  $o$    when v_stage = 'lost' and t.paid_by_company_at is null then$o$,
  $n$    when v_stage = 'not_disputed' and v_charge then 'No grounds to dispute: the renter is charged by itself within the hour (the deposit first, then a pay link).'
    when v_stage = 'not_disputed' and t.paid_by_company_at is null then 'No grounds to dispute: an Admin pays the issuer (To do), then presses Paid the authority.'
    when v_stage = 'lost' and t.paid_by_company_at is null then$n$);
select pg_temp.patch_fn('app.ticket_flow(uuid, text)'::regprocedure,
  $o$'Pay it (only if lost; an Admin To do)'$o$, $n$'Pay it (an Admin To do)'$n$);
select pg_temp.patch_fn('app.ticket_flow(uuid, text)'::regprocedure,
  $o$coalesce(v_stage, 'to_file') in ('to_file', 'filed'),$o$, $n$coalesce(v_stage, 'to_file') in ('to_file', 'filed', 'not_disputed'),$n$);
select pg_temp.patch_fn('app.ticket_flow(uuid, text)'::regprocedure,
  $o$'reference', t.dispute_reference);$o$, $n$'reference', t.dispute_reference, 'grounds', app.ticket_dispute_grounds(t));$n$);

-- a charge by the system goes to the deposit, and what the deposit does not cover to the pay link (no card is assumed)
select pg_temp.patch_all($o$'charged_to', case p ->> 'charged_from' when 'deposit' then 'your deposit' else 'your card on file' end,$o$,
  $n$'charged_to', case p ->> 'charged_from' when 'deposit' then 'your deposit' when 'pay_link' then 'the pay link on your booking (Pay the balance)'
                    else case when (select b2.card_on_file_id from bookings b2 where b2.id = v_booking) is not null then 'your card on file'
                              else 'the pay link on your booking (Pay the balance)' end end,$n$);

-- ================================================================ 3. the To dos
insert into task_rules (task_type, queue, title, priority, due_kind, due_amount, procedure_no, completion_rule, description) values
  ('recover_charge_failed', 'finance', 'A charge to a renter did not go through by itself', 'high', 'business_days', 1, 11, null,
   'REQ-1219: the hourly charge job could not bill a toll, ticket or return charge. The To do gives the reason. Fix what it names (evidence, a reading, an Admin for damage), then the job bills it within the hour.'),
  ('recover_charge_review', 'finance', 'Return charges never billed: bill or waive', 'normal', 'business_days', 2, 11, null,
   'REQ-1219: the return charges of an older return were never billed. Bill them (Money, Charge after the rental) or waive each with the reason.'),
  ('return_review_charges', 'fleet', 'Confirm the return so its charges can be billed', 'high', 'business_days', 1, 5, null,
   'REQ-1219: the return has new damage or a missing reading, so it is not confirmed by itself. Review the return report; the km, fuel and other return charges are then billed within the hour.'),
  ('return_reading_missing', 'fleet', 'Odometer or fuel reading missing on a return', 'high', 'business_days', 1, 5, null,
   'REQ-1219: without both odometer readings the km overage cannot be worked out, and without both fuel readings the fuel cannot. Read them from the dashboard photos and correct the return.')
on conflict (task_type) do nothing;

-- ================================================================ 4. the job
-- notices still waiting to be filed are re-graded (a plate matched later, a duplicate closed): no grounds, no dispute
create or replace function app.ticket_regrade(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare t toll_tickets; n integer := 0;
begin
  for t in select * from toll_tickets where dispute_stage = 'to_file' and dispute_reference is null and status in ('logged', 'matched') and paid_by_company_at is null loop
    if app.ticket_dispute_grounds(t) is null then
      update toll_tickets set dispute_stage = 'not_disputed', dispute_decision_note = 'No grounds to dispute (REQ-1219): paid and charged' where id = t.id;
      update tasks set status = 'cancelled', completed_at = p_now,
                       completion_note = 'REQ-1219: no grounds to dispute. An Admin To do pays it and whoever had the car is charged.'
       where related_table = 'toll_tickets' and related_id = t.id and task_type = 'ticket_dispute' and status in ('open', 'in_progress', 'waiting');
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;
revoke all on function app.ticket_regrade(timestamptz) from public, anon, authenticated;
grant execute on function app.ticket_regrade(timestamptz) to service_role;

create or replace function app.job_recover_charges(p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  s program_settings := app.settings();
  v_run uuid;
  r record;
  b bookings;
  v jsonb;
  v_res jsonb;
  v_stmt uuid;
  v_fail text;
  v_kind text;
  v_out jsonb := '{}'::jsonb;
  n_regraded integer := 0; n_pay integer := 0; n_tolls integer := 0; n_toll_fail integer := 0;
  n_returns integer := 0; n_return_wait integer := 0; n_old integer := 0; n_readings integer := 0;
begin
  if app.from_browser() then raise exception 'The charge job runs on the server only' using errcode = '42501'; end if;
  if not coalesce(s.recover_charges_auto, true) then return jsonb_build_object('skipped', 'recover_charges_auto is off'); end if;
  if app.local_hour(p_now) < 8 or app.local_hour(p_now) > 20 then return jsonb_build_object('skipped', 'outside 8 am to 9 pm Toronto'); end if;
  v_run := app.job_claim('recover-charges', to_char(p_now at time zone 'UTC', 'YYYY-MM-DD"T"HH24'));
  if v_run is null then return jsonb_build_object('skipped', 'already run this hour'); end if;
  perform set_config('app.system_job', 'on', true);
  begin
    -- 1. no grounds, no dispute
    n_regraded := app.ticket_regrade(p_now);

    -- 2. the issuer is paid: an Admin To do (money out is only prepared); a 407 statement is one To do
    for r in select coalesce(case when tt.kind = 'toll_invoice' then tt.import_batch_id end, tt.id) as grp, min(tt.kind) as kind,
                    min(tt.authority) as authority, count(*) as n, sum(tt.amount_cents) as amount, min(tt.due_on) as due_on,
                    (array_agg(tt.id order by tt.occurred_at, tt.id))[1] as first_id, min(tt.notice_number) as notice,
                    (array_agg(tt.booking_id order by tt.occurred_at, tt.id))[1] as booking_id, (array_agg(tt.vehicle_id order by tt.occurred_at, tt.id))[1] as vehicle_id
               from toll_tickets tt
              where tt.dispute_stage = 'not_disputed' and tt.paid_by_company_at is null
                and tt.status not in ('closed', 'company_paid', 'forwarded_to_owner') and tt.matched_to not in ('owner_outside_program', 'turo_only')
              group by 1
    loop
      if not exists (select 1 from tasks k where k.dedupe_key = 'ticket_pay:' || r.grp and k.status <> 'cancelled') then
        perform app.raise_task(p_type => 'ticket_pay', p_queue => 'admin',
            p_title => left(case when r.kind = 'toll_invoice'
                                 then format('Pay %s: %s toll%s, $%s', coalesce(r.authority, '407 ETR'), r.n, case when r.n > 1 then 's' else '' end, to_char(r.amount / 100.0, 'FM999990.00'))
                                 else format('Pay ticket %s, $%s', coalesce(r.notice, 'notice'), to_char(r.amount / 100.0, 'FM999990.00')) end, 200),
            p_detail => left(format('No grounds to dispute (REQ-1219). Pay it on the issuer''s page (a card is never typed by an agent), then press Paid the authority on %s with the payment reference. The renter is charged by itself: the deposit first, then a pay link.',
                                    case when r.n > 1 then 'each of these notices (Money > Tolls and tickets)' else 'the notice' end), 2000),
            p_booking => case when r.n = 1 then r.booking_id end, p_vehicle => case when r.n = 1 then r.vehicle_id end,
            p_related_table => 'toll_tickets', p_related_id => r.first_id,
            p_due_at => app.local_midnight(greatest(app.local_date(p_now), coalesce(r.due_on - 2, app.add_business_days(app.local_date(p_now), 2))) + 1),
            p_dedupe => 'ticket_pay:' || r.grp);
        n_pay := n_pay + 1;
      end if;
    end loop;

    -- 3. renters charged for their confirmed tolls and tickets: the deposit first, the rest owed (the pay link follows)
    for r in select tt.booking_id, array_agg(tt.id order by tt.occurred_at, tt.id) as ids
               from toll_tickets tt join bookings bk on bk.id = tt.booking_id
              where tt.matched_to = 'renter' and tt.status = 'matched' and tt.amount_line_item_id is null and tt.document_id is not null
                and not app.toll_dispute_open(tt.id) and bk.status in ('returned', 'closed')
                and (tt.matched_by is not null or tt.match_confidence = 'high')
              group by tt.booking_id
    loop
      begin
        v := app.charge_toll_ticket(r.ids, null, p_now);
        n_tolls := n_tolls + (select count(*) from jsonb_array_elements(v) x where x ->> 'result' = 'charged')::integer;
        v_fail := (select string_agg(distinct x ->> 'reason', '; ') from jsonb_array_elements(v) x where x ->> 'result' <> 'charged');
      exception when others then
        v_fail := sqlerrm;
      end;
      if v_fail is not null then
        n_toll_fail := n_toll_fail + 1;
        select * into b from bookings where id = r.booking_id;
        perform app.raise_task(p_type => 'recover_charge_failed',
            p_title => left(format('Booking %s: a toll or ticket was not charged by itself', b.booking_number), 200),
            p_detail => left('Reason: ' || v_fail || '. Open the notices on the booking (Money > Tolls and tickets) and fix what the reason names; the job charges it within the hour.', 2000),
            p_booking => b.id, p_renter => b.renter_id, p_dedupe => 'recover_charge_failed:toll:' || b.id);
      end if;
    end loop;

    -- 4. the return charges (km, fuel, late return, cleaning, keys), a day after the return
    for r in select bk.id from bookings bk
              where bk.status in ('returned', 'closed') and bk.booking_type::text <> 'owner'
                and coalesce(bk.checked_in_at, bk.return_at) < p_now - interval '24 hours'
                and coalesce(bk.checked_in_at, bk.return_at) >= p_now - interval '90 days'
                and exists (select 1 from booking_line_items li join fee_types f on f.code = li.charge_type
                             where li.booking_id = bk.id and li.statement_id is null and li.voided_at is null and li.charged_to_renter
                               and li.assessment_key is not null and li.toll_ticket_id is null and li.stage in ('check_in', 'after_return')
                               and li.amount_cents > 0 and f.family <> 'damage')
                -- a damage line waiting goes on the Admin's statement with the rest (issue_booking_statement needs an Admin)
                and not exists (select 1 from booking_line_items li join fee_types f on f.code = li.charge_type
                                 where li.booking_id = bk.id and li.statement_id is null and li.voided_at is null and f.family = 'damage')
    loop
      select * into b from bookings where id = r.id;
      if coalesce(b.checked_in_at, b.return_at) < p_now - make_interval(days => s.deposit_auto_max_age_days) then
        -- an older return is not billed by surprise: Finance bills or waives it
        perform app.raise_task(p_type => 'recover_charge_review',
            p_title => left(format('Booking %s: return charges never billed', b.booking_number), 200),
            p_detail => 'The return was more than ' || s.deposit_auto_max_age_days || ' days ago. Bill the charges (Money, Charge after the rental) or waive each with the reason.',
            p_booking => b.id, p_renter => b.renter_id, p_dedupe => 'recover_charge_review:' || b.id);
        n_old := n_old + 1;
        continue;
      end if;
      begin
        if exists (select 1 from condition_reports c where c.booking_id = b.id and c.kind = 'return' and c.completed_at is not null and c.reviewed_at is null) then
          if b.odometer_in_km is not null and b.odometer_out_km is not null and b.fuel_in_pct is not null and b.fuel_out_pct is not null
             and jsonb_array_length(coalesce(app.return_findings(b.id) -> 'new_damage', '[]'::jsonb)) = 0 then
            perform app.submit_return_findings(b.id, null);
          else
            perform app.raise_task(p_type => 'return_review_charges',
                p_title => left(format('Booking %s: confirm the return so its charges can be billed', b.booking_number), 200),
                p_detail => 'New damage or a missing reading stops the return from being confirmed by itself. Review the return report on the booking.',
                p_booking => b.id, p_vehicle => b.vehicle_id, p_dedupe => 'return_review_charges:' || b.id);
            n_return_wait := n_return_wait + 1;
            continue;
          end if;
        end if;
        if not exists (select 1 from booking_statements st where st.booking_id = b.id and st.kind = 'check_in') then
          v_stmt := app.issue_booking_statement(b.id, null, p_now);
          v_res := app.settle_deposit(b.id, null, '{"mode": "apply_only"}'::jsonb, p_now);
        else
          v := app.charge_after_rental(b.id, null, p_now);
          v_stmt := (v ->> 'statement_id')::uuid;
        end if;
        if v_stmt is not null and exists (select 1 from booking_line_items li where li.statement_id = v_stmt and li.voided_at is null and li.amount_cents > 0) then
          select case when bool_and(li.charge_type = 'mileage_overage') then 'mileage'
                      when bool_and(li.charge_type in ('fuel', 'recharging', 'fuel_service_fee')) then 'fuel'
                      else 'return' end
            into v_kind from booking_line_items li where li.statement_id = v_stmt and li.voided_at is null and li.amount_cents > 0;
          perform app.emit_event('renter_extra_charge', 'booking_statement', v_stmt,
            jsonb_build_object('booking_id', b.id, 'booking_number', b.booking_number, 'renter_id', b.renter_id, 'charge_kind', v_kind,
                               'total_cents', (select charges_cents + hst_cents from booking_statements where id = v_stmt), 'statement_id', v_stmt,
                               'charged_from', case when app.booking_balance_open(b.id) > 0 then 'pay_link' else 'deposit' end),
            'renter_extra_charge:' || v_stmt || ':return');
          n_returns := n_returns + 1;
        end if;
      exception when others then
        perform app.raise_task(p_type => 'recover_charge_failed',
            p_title => left(format('Booking %s: the return charges were not billed by themselves', b.booking_number), 200),
            p_detail => left('Reason: ' || sqlerrm || '. Fix what the reason names on the booking; the job bills it within the hour.', 2000),
            p_booking => b.id, p_renter => b.renter_id, p_dedupe => 'recover_charge_failed:return:' || b.id);
      end;
    end loop;

    -- 5. a return without both readings: km and fuel cannot be worked out
    for r in select bk.id, bk.booking_number, bk.vehicle_id from bookings bk
              where bk.status in ('returned', 'closed') and bk.booking_type::text <> 'owner'
                and coalesce(bk.checked_in_at, bk.return_at) < p_now - interval '24 hours'
                and coalesce(bk.checked_in_at, bk.return_at) >= p_now - make_interval(days => s.deposit_auto_max_age_days)
                and exists (select 1 from condition_reports c where c.booking_id = bk.id and c.kind = 'return' and c.completed_at is not null)
                and (bk.odometer_in_km is null or bk.odometer_out_km is null or bk.fuel_in_pct is null or bk.fuel_out_pct is null)
    loop
      perform app.raise_task(p_type => 'return_reading_missing',
          p_title => left(format('Booking %s: odometer or fuel reading missing', r.booking_number), 200),
          p_detail => 'Read the odometer and fuel at the pickup and the return from the dashboard photos and correct the readings, so the km overage and fuel are billed.',
          p_booking => r.id, p_vehicle => r.vehicle_id, p_dedupe => 'return_reading_missing:' || r.id);
      n_readings := n_readings + 1;
    end loop;

    v_out := jsonb_build_object('regraded', n_regraded, 'pay_todos', n_pay, 'tolls_charged', n_tolls, 'toll_bookings_failed', n_toll_fail,
                                'returns_billed', n_returns, 'returns_waiting', n_return_wait, 'old_returns', n_old, 'readings_missing', n_readings);
    perform app.job_succeed(v_run, v_out);
  exception when others then
    perform app.job_fail(v_run, sqlerrm);
    v_out := jsonb_build_object('failed', sqlerrm);
  end;
  perform set_config('app.system_job', '', true);
  return v_out;
end $$;
revoke all on function app.job_recover_charges(timestamptz) from public, anon, authenticated;
grant execute on function app.job_recover_charges(timestamptz) to service_role;

-- ================================================================ 5. the Finance agent does the checks (proactive)
alter table agent_escalations drop constraint if exists agent_escalations_source_check;
alter table agent_escalations add constraint agent_escalations_source_check check (source in ('chat', 'auto_reply', 'staff', 'undo', 'todo'));

create or replace function app.agent_finance_steps(p_type text) returns text
language sql immutable as $$
  select case p_type
    when 'deposit_review_sweep' then
      'Do the deposit check sweep now. 1. 407 ETR: open the 407 account link of the sweep (Money > Deposit reviews). If it asks for a password or a code, hand back: never type one. Download the newest statement and upload it on Money > Tolls and tickets > Read a notice; the site reads it, matches each trip to its booking and charges the renter by itself. 2. Every ticket place on the sweep: open its link, look up each plate (the company RIN is on the sweep page) and record found or nothing for that place. A ticket found: save it and upload it on Read a notice. 3. When every place is checked, finish with complete_todo and say what you found. Never pay anything: paying is an Admin To do.'
    when 'ticket_dispute' then
      'This notice has grounds to dispute (the To do says which). Call list_tolls with the notice number and follow flow.links: file the dispute on the issuer''s page with true facts only, then dispute_ticket stage filed with the grounds and the issuer''s reference. If the issuer page is not in the links or asks for a password, hand back.'
    else
      'A charge did not go through by itself. Read the reason, look at the booking (get_booking, fee_evidence, list_tolls). If you can fix it with your tools, do it; otherwise hand back with the reason and what a person must do. Never tell a renter an amount yourself: the system emails them.'
  end
$$;

create or replace function app.agent_finance_todo() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  perform app.agent_enqueue('finance', 'todo', new.id::text, new.title,
    app.agent_finance_steps(new.task_type) || E'\n\nThe To do (' || new.id || '): ' || coalesce(new.detail, ''), null,
    case when new.priority in ('urgent', 'high') then 2 else 3 end);
  return null;
exception when others then
  raise warning 'agent queue: To do % not queued: %', new.id, sqlerrm;
  return null;
end $$;
revoke all on function app.agent_finance_todo() from public, anon, authenticated;
grant execute on function app.agent_finance_todo() to service_role;
create trigger tasks_agent_finance after insert on tasks for each row
  when (new.queue = 'finance' and new.task_type in ('deposit_review_sweep', 'ticket_dispute', 'recover_charge_failed', 'recover_charge_review'))
  execute function app.agent_finance_todo();

-- ================================================================ 6. now: re-grade, close stale sweeps, give the agent the open checks
select app.ticket_regrade(now());
-- a newer open sweep covers every plate of an older one
update tasks k set status = 'cancelled', completed_at = now(), completion_note = 'REQ-1219: a newer deposit check sweep covers these plates'
 where k.task_type = 'deposit_review_sweep' and k.status in ('open', 'in_progress', 'waiting')
   and exists (select 1 from tasks n where n.task_type = 'deposit_review_sweep' and n.status in ('open', 'in_progress', 'waiting') and n.created_at > k.created_at);
select app.agent_enqueue('finance', 'todo', k.id::text, k.title,
         app.agent_finance_steps(k.task_type) || E'\n\nThe To do (' || k.id || '): ' || coalesce(k.detail, ''), null, 2)
  from tasks k
 where k.queue = 'finance' and k.status in ('open', 'in_progress', 'waiting') and k.task_type in ('deposit_review_sweep', 'ticket_dispute');

-- ================================================================ 7. the schedule
do $$
begin
  if not exists (select 1 from pg_available_extensions where name = 'pg_cron') then return; end if;
  begin
    create extension if not exists pg_cron;
  exception when others then
    raise warning 'pg_cron could not be created in this database (%): the charge job is not scheduled', sqlerrm;
    return;
  end;
  perform cron.schedule('carmacars-req1219-recover-charges', '40 * * * *', $q$select app.job_recover_charges()$q$);
end $$;

select set_config('app.settings_gen', gen_random_uuid()::text, true);
