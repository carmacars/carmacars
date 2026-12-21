-- 7342 (REQ-1230, REQ-1231, REQ-1232; Abbas Dec 21 2026): the finance agent downloads the 407 statements and checks the ticket
-- places by itself, pays the issuers with the company card saved in their accounts, and disputes a ticket no booking matches.
-- Live Dec 18 to 21: 33 renter 407 tolls waited for a copy of the statement, the sweep To do of Dec 18 was never done, and every
-- finance agent run that needed the browser failed (the runner side is fixed in office-agent/agent.mjs).
--   1. read_toll_notice (connector): the agent's downloaded statement or notice, read as the Read a notice screen reads it (the web
--      layer stores and reads the file, then server_api_toll_file_record saves it). server_api_toll_file_context gives the
--      reader the issuer profiles and plates for a confirmed preview.
--   2. app.toll_read_save: a line that is already logged gets the file attached (a notice with no copy) and leaves the read, so
--      a statement read twice never stops the automatic confirm and the hourly job then charges the renter. Same on the screen.
--   3. record_ticket_paid (connector) = "Paid the authority"; the pay To do closes by itself once every notice of it is paid.
--   4. A ticket no booking matches (unmatched an hour after it was logged) has grounds: it is disputed (REQ-1232).
--   5. The pay To dos go to the finance agent: pay with the card saved in the issuer's account (or typed by name from the
--      browser's secrets), the exact amount, at most $1,000 a To do; anything else is handed back.
-- No applied migration is edited.
set local check_function_bodies = off;

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare r record;
begin
  for r in select (aclexplode(p.proacl)).grantee as g, (aclexplode(p.proacl)).privilege_type as t from pg_proc p where p.oid = p_old loop
    if r.g = 0 then execute format('grant %s on function %s to public', r.t, p_new);
    else execute format('grant %s on function %s to %I', r.t, p_new, (select rolname from pg_roles where oid = r.g)); end if;
  end loop;
end $$;
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7342: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ 2. a line already logged: the file attached to it
alter function app.toll_read_save(uuid, jsonb) rename to toll_read_save_pre7342;
create function app.toll_read_save(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r jsonb := app.toll_read_save_pre7342(p_by, p);
  v_read uuid := (r ->> 'id')::uuid;
  v_doc uuid := nullif(p ->> 'document_id', '')::uuid;
  v_hold text[];
  n_attached integer := 0;
  n_dup integer := 0;
begin
  -- a statement held from charging (5147: a credit left out, a total that does not add up) attaches nothing: a person checks it
  -- a read with no file (typed or read from a photo by hand) keeps "Already logged" for a person, as before
  select charge_hold into v_hold from toll_notice_reads where id = v_read;
  if v_doc is null or cardinality(coalesce(v_hold, '{}')) > 0 then return r; end if;
  with d as (
    select distinct on (l.id) l.id as lid, t.id as tid, t.document_id
      from toll_notice_read_lines l join toll_notice_reads x on x.id = l.read_id
      join toll_tickets t on t.amount_cents = l.amount_cents
                         and ((nullif(btrim(l.notice_number), '') is not null and t.authority = coalesce(nullif(btrim(l.authority), ''), x.authority) and t.notice_number = btrim(l.notice_number)
                               and (app.norm_plate(l.plate) is null or app.norm_plate(t.plate) = app.norm_plate(l.plate)))
                           or (app.norm_plate(l.plate) is not null and app.norm_plate(t.plate) = app.norm_plate(l.plate) and t.occurred_at = l.occurred_at))
     where l.read_id = v_read and l.status <> 'excluded'
     order by l.id, t.created_at),
  att as (update toll_tickets t set document_id = v_doc from d where t.id = d.tid and t.document_id is null returning t.id),
  ex as (update toll_notice_read_lines l set status = 'excluded', toll_ticket_id = d.tid, problems = '{}',
                result_reason = case when d.document_id is null then 'Already logged: this file is now attached to it' else 'Already logged' end
           from d where l.id = d.lid returning l.id)
  select (select count(*) from att), (select count(*) from ex) into n_attached, n_dup;
  if n_dup = 0 then return r; end if;
  -- nothing new on it: the read is done (the file stays on the notices it was attached to)
  if not exists (select 1 from toll_notice_read_lines l where l.read_id = v_read and l.status <> 'excluded') then
    update toll_notice_reads set status = 'confirmed', confirmed_by = p_by, confirmed_at = now(),
           result = coalesce(result, '{}'::jsonb) || jsonb_build_object('already_logged', n_dup, 'file_attached', n_attached)
     where id = v_read;
    update tasks set status = 'done', completed_at = now(), completion_note = 'Every line was already logged; the file is attached to them (REQ-1230).'
     where dedupe_key in ('toll_read_review:' || v_read, 'toll_read_exceptions:' || v_read) and status in ('open', 'in_progress', 'waiting');
  end if;
  return app.toll_read_get(p_by, v_read) || jsonb_build_object('already_logged', n_dup, 'file_attached', n_attached);
end $$;
revoke all on function app.toll_read_save(uuid, jsonb) from public, anon, authenticated;
select pg_temp.copy_grants('app.toll_read_save(uuid, jsonb)'::regprocedure, 'app.toll_read_save_pre7342(uuid, jsonb)'::regprocedure);

-- ================================================================ 1. read_toll_notice (connector)
alter function app.api_call(text, text, jsonb, text) rename to api_call_pre7342;
create function app.api_call(p_hash text, p_tool text, p_args jsonb, p_client text default null) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  a jsonb := coalesce(p_args, '{}'::jsonb);
  chk jsonb;
  k api_keys;
  v_args jsonb;
  pv api_previews;
  v_result jsonb;
  v_confirm boolean := coalesce((a ->> 'confirm')::boolean, false);
begin
  -- REQ-1232: never record (or pay) a notice twice: the preview already says it was paid
  if p_tool = 'record_ticket_paid' and exists (select 1 from toll_tickets t where t.id::text = a ->> 'id' and t.paid_by_company_at is not null) then
    return jsonb_build_object('ok', false, 'status', 409, 'error', 'This notice is already recorded as paid to the issuer: do not pay it again.');
  end if;
  if p_tool <> 'read_toll_notice' then return app.api_call_pre7342(p_hash, p_tool, p_args, p_client); end if;
  v_args := a - 'confirm' - 'preview_id' - 'file_base64' - 'file'
            || jsonb_build_object('file_sha256', encode(sha256(convert_to(coalesce(a ->> 'file_base64', ''), 'UTF8')), 'hex'), 'file_chars', length(coalesce(a ->> 'file_base64', '')));
  chk := app.api_key_check(p_hash, 'admin:write', p_tool, v_args, p_client);
  if not (chk ->> 'ok')::boolean then return chk; end if;
  k := jsonb_populate_record(null::api_keys, chk -> 'key');
  perform app.door_begin(k.user_id, 'aal2');
  begin
    if coalesce((v_args ->> 'file_chars')::integer, 0) = 0 then
      raise exception 'file_base64: the statement or notice, base64 (on the agents'' server: file, the name of the downloaded file)' using errcode = '22023';
    end if;
    if not app.user_runs_finance(k.user_id) then raise exception 'Finance or an Admin reads notices' using errcode = '42501'; end if;
    if not v_confirm then
      insert into api_previews (key_id, user_id, tool, args, before, after) values (k.id, k.user_id, p_tool, v_args, null, null) returning * into pv;
      v_result := jsonb_build_object('preview', true, 'preview_id', pv.id, 'tool', p_tool, 'expires_at', pv.created_at + interval '10 minutes',
        'will_do', format('Store %s and read it as the Read a notice screen does. A trip or ticket already logged gets this file attached; new lines are matched and confirmed by themselves when they pass their checks, and the hourly job charges the renters.', coalesce(v_args ->> 'file_name', 'the file')),
        'next', 'Nothing was changed. To do it, call this tool again with exactly the same arguments plus "confirm": true and "preview_id": "' || pv.id || '".');
    else
      select * into pv from api_previews where id = nullif(a ->> 'preview_id', '')::uuid for update;
      if pv.id is null or pv.key_id <> k.id or pv.tool <> p_tool then raise exception 'Preview first: call without confirm, then confirm with its preview_id' using errcode = '22023'; end if;
      if pv.used_at is not null then raise exception 'This preview was already used: preview again' using errcode = '22023'; end if;
      if pv.created_at < now() - interval '10 minutes' then raise exception 'This preview is more than 10 minutes old: preview again' using errcode = '22023'; end if;
      if pv.args is distinct from v_args then raise exception 'The arguments differ from the preview: preview again with these' using errcode = '22023'; end if;
      update api_previews set used_at = now() where id = pv.id;
      -- the web layer stores and reads the bytes it holds (checked against the fingerprint), then saves with server_api_toll_file_record
      v_result := jsonb_build_object('run', 'toll_file', 'actor', k.user_id, 'params', v_args);
    end if;
  exception when others then
    insert into api_calls (key_id, user_id, tool, target, args, ok, error, client) values (k.id, k.user_id, p_tool, p_tool, v_args, false, left(sqlerrm, 500), left(p_client, 64));
    return jsonb_build_object('ok', false, 'status', case sqlstate when '42501' then 403 else 400 end, 'error', regexp_replace(sqlerrm, '^.*?ERROR:\s*', ''));
  end;
  insert into api_calls (key_id, user_id, tool, target, args, ok, client)
  values (k.id, k.user_id, case when v_confirm then p_tool else p_tool || ':preview' end, coalesce(v_args ->> 'file_name', p_tool), v_args, true, left(p_client, 64));
  return jsonb_build_object('ok', true, 'result', v_result);
end $$;
revoke all on function app.api_call(text, text, jsonb, text) from public, anon, authenticated;
select pg_temp.copy_grants('app.api_call(text, text, jsonb, text)'::regprocedure, 'app.api_call_pre7342(text, text, jsonb, text)'::regprocedure);

-- the key and its confirmed preview of read_toll_notice, checked again (within 5 minutes of the confirm); the agent's user
create function app.toll_file_preview(p_hash text, p_preview uuid) returns api_previews
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare k api_keys; pv api_previews;
begin
  select * into k from api_keys where key_hash = p_hash and revoked_at is null;
  select * into pv from api_previews where id = p_preview;
  if k.id is null or pv.id is null or pv.key_id <> k.id or pv.tool <> 'read_toll_notice' or pv.used_at is null or pv.used_at < now() - interval '5 minutes' then
    raise exception 'Not a confirmed statement or notice' using errcode = '42501';
  end if;
  return pv;
end $$;

-- what the reader needs (the issuer profiles, the plates), for a confirmed read_toll_notice
create function public.server_api_toll_file_context(p_hash text, p_preview uuid) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare pv api_previews := app.toll_file_preview(p_hash, p_preview);
begin
  perform app.door_begin(pv.user_id, 'aal2');
  return app.toll_read_context(pv.user_id);
end $$;

-- the web layer stored and read the file of a confirmed read_toll_notice: the document, then the read (once)
create function public.server_api_toll_file_record(p_hash text, p_preview uuid, p_path text, p_mime text, p_sha text, p_title text, p_save jsonb, p_client text default null) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  pv api_previews := app.toll_file_preview(p_hash, p_preview);
  v_doc uuid;
  r jsonb;
begin
  if exists (select 1 from api_calls x where x.key_id = pv.key_id and x.tool = 'read_toll_notice:stored' and x.target = p_preview::text) then raise exception 'Already stored' using errcode = '23505'; end if;
  perform app.door_begin(pv.user_id, 'aal2');
  v_doc := (app.toll_read_document(pv.user_id, jsonb_build_object('storage_path', p_path, 'mime_type', p_mime, 'sha256', p_sha, 'title', p_title)) ->> 'id')::uuid;
  r := app.toll_read_save(pv.user_id, coalesce(p_save, '{}'::jsonb) || jsonb_build_object('document_id', v_doc));
  insert into api_calls (key_id, user_id, tool, target, args, after, ok, client)
  values (pv.key_id, pv.user_id, 'read_toll_notice:stored', p_preview::text, pv.args, jsonb_build_object('document_id', v_doc, 'read_id', r ->> 'id'), true, left(p_client, 64));
  return jsonb_build_object('done', true, 'document_id', v_doc, 'read_id', r ->> 'id', 'read_status', r ->> 'status',
    'lines', (select count(*) from toll_notice_read_lines l where l.read_id = (r ->> 'id')::uuid),
    'already_logged', coalesce((r ->> 'already_logged')::integer, 0), 'file_attached', coalesce((r ->> 'file_attached')::integer, 0),
    'problems', r -> 'problems',
    'next', 'New lines are confirmed by themselves within the hour when they pass their checks; otherwise Finance checks them on Tolls and tickets > Read a notice.');
end $$;
revoke all on function app.toll_file_preview(text, uuid), public.server_api_toll_file_context(text, uuid),
  public.server_api_toll_file_record(text, uuid, text, text, text, text, jsonb, text) from public, anon, authenticated;
grant execute on function app.toll_file_preview(text, uuid), public.server_api_toll_file_context(text, uuid),
  public.server_api_toll_file_record(text, uuid, text, text, text, text, jsonb, text) to service_role;

-- ================================================================ 3. record_ticket_paid = "Paid the authority"
alter function app.api_action(text) rename to api_action_pre7342;
create function app.api_action(p_tool text) returns jsonb
language sql immutable as $$
  select case p_tool
    when 'record_ticket_paid' then '{"call":"admin_do","name":"toll_authority_paid","target":"toll"}'::jsonb
    else app.api_action_pre7342(p_tool) end
$$;
revoke all on function app.api_action(text) from public, anon, authenticated;
select pg_temp.copy_grants('app.api_action(text)'::regprocedure, 'app.api_action_pre7342(text)'::regprocedure);

-- the pay To do closes once every notice it pays is paid (one To do per 407 statement, or per ticket)
create function app.ticket_pay_close() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  update tasks k set status = 'done', completed_at = now(), completion_note = 'Every notice it pays is recorded as paid to the issuer (REQ-1232).'
   where k.task_type = 'ticket_pay' and k.status in ('open', 'in_progress', 'waiting')
     and (k.dedupe_key = 'ticket_pay:' || new.id
          or (new.import_batch_id is not null and k.dedupe_key = 'ticket_pay:' || new.import_batch_id
              and not exists (select 1 from toll_tickets o where o.import_batch_id = new.import_batch_id and o.kind = 'toll_invoice' and o.dispute_stage = 'not_disputed'
                                and o.paid_by_company_at is null and o.status not in ('closed', 'forwarded_to_owner') and o.matched_to not in ('owner_outside_program', 'turo_only'))));
  return null;
end $$;
revoke all on function app.ticket_pay_close() from public, anon, authenticated;
grant execute on function app.ticket_pay_close() to service_role;
create trigger toll_tickets_ticket_pay_close after update of paid_by_company_at on toll_tickets
  for each row when (old.paid_by_company_at is null and new.paid_by_company_at is not null) execute function app.ticket_pay_close();

-- ================================================================ 4. no booking matches: grounds to dispute (REQ-1232)
-- an hour after it was logged (the match runs at once; a person may tie it meanwhile), an unmatched notice on one of our cars
select pg_temp.patch_fn('app.ticket_dispute_grounds(toll_tickets)'::regprocedure,
$o$                  order by o.created_at limit 1), 'another notice')
  end$o$,
$n$                  order by o.created_at limit 1), 'another notice')
    when t.kind <> 'toll_invoice' and t.matched_to = 'unmatched' and t.status = 'logged' and t.vehicle_id is not null and t.created_at < now() - interval '1 hour'
         and coalesce(t.match_evidence ->> 'decision', '') not in ('auto', 'review', 'conflict')
      then 'No booking matches this notice: the car was not on a rental then'
  end$n$);
-- the hourly re-grade also moves such a notice back to "dispute it" (its dispute To do opens with the stage)
select pg_temp.patch_fn('app.ticket_regrade(timestamptz)'::regprocedure,
$o$  return n;
end$o$,
$n$  for t in select * from toll_tickets where dispute_stage = 'not_disputed' and dispute_reference is null and status = 'logged' and matched_to = 'unmatched'
             and kind <> 'toll_invoice' and paid_by_company_at is null and coalesce((app.settings()).toll_dispute_first, true) loop
    if app.ticket_dispute_grounds(t) is not null then
      update toll_tickets set dispute_stage = 'to_file', dispute_decision_note = null where id = t.id;
      n := n + 1;
    end if;
  end loop;
  return n;
end$n$);

-- the hourly job does not open a pay To do for a ticket no booking matches (it goes to dispute after its first hour), and the
-- pay To do names the Finance agent's card payment
select pg_temp.patch_fn('app.job_recover_charges(timestamptz)'::regprocedure,
$o$and tt.matched_to not in ('owner_outside_program', 'turo_only')
              group by 1$o$,
$n$and tt.matched_to not in ('owner_outside_program', 'turo_only')
                and not (tt.kind <> 'toll_invoice' and tt.matched_to = 'unmatched' and tt.status = 'logged')
              group by 1$n$);
select pg_temp.patch_fn('app.job_recover_charges(timestamptz)'::regprocedure,
$o$Pay it on the issuer''s page (a card is never typed by an agent), then press$o$,
$n$The Finance agent pays it on the issuer''s page with the company card (REQ-1232); a person may pay it instead. Then press$n$);

-- ================================================================ 5. the pay To dos go to the finance agent
create or replace function app.agent_finance_steps(p_type text) returns text
language sql immutable as $$
  select case p_type
    when 'deposit_review_sweep' then
      'Do the deposit check sweep now. 1. 407 ETR: open the 407 account link of the sweep (Money > Deposit reviews). To sign in, type the names CARMA_407_USER and CARMA_407_PASSWORD exactly as written (the browser fills in the real values). If it asks for a code, or the names are not set up, hand back with "407 sign-in needed". Download every statement or trip file newer than the last one read (CSV if offered, else PDF), then call read_toll_notice with file = the downloaded file''s name (preview, then confirm): the site attaches it to the trips already logged and reads the new ones; the hourly job charges the renters. 2. Every ticket place on the sweep: open its link, look up each plate (the company RIN is on the sweep page) and record found or nothing for that place. A ticket found: download or screenshot it and read_toll_notice it. 3. When every place is checked, finish with complete_todo and say what you found.'
    when 'ticket_dispute' then
      'This notice has grounds to dispute (the To do says which; "No booking matches" means the car was not on a rental then). Call list_tolls with the notice number and follow flow.links: file the dispute on the issuer''s page with true facts only, then dispute_ticket stage filed with the grounds and the issuer''s reference. If the issuer page is not in the links or asks for a password, hand back.'
    when 'ticket_pay' then
      'Pay the issuer with the company card (REQ-1232). 1. list_tolls the notices of this To do; pay only notices at not_disputed, never one in dispute. 2. Open the issuer''s page from flow.links. 407 ETR: sign in by the names CARMA_407_USER and CARMA_407_PASSWORD and pay with the card saved on the account. A place with no saved card: type the names CARMA_CARD_NUMBER, CARMA_CARD_EXPIRY, CARMA_CARD_CVC, CARMA_CARD_NAME and CARMA_CARD_POSTAL (the browser fills in the values; never type a number yourself). 3. Pay exactly the amount of these notices, at most $1,000 for this To do. If the page asks for a different amount, more than $1,000, a code, or no saved card and no card names work: pay nothing and hand back with what the page shows. 4. After the page shows the payment done, record_ticket_paid for each notice with the confirmation number; the To do closes by itself. Never pay twice: if list_tolls shows a notice already paid, or the issuer''s payment history already shows this payment, skip it and record_ticket_paid with that payment''s number.'
    else
      'A charge did not go through by itself. Read the reason, look at the booking (get_booking, fee_evidence, list_tolls). A missing copy of the 407 statement: download it from the 407 account (sign in by the names CARMA_407_USER and CARMA_407_PASSWORD) and read_toll_notice it with file = its name. Otherwise fix it with your tools if you can, or hand back with the reason and what a person must do. Never tell a renter an amount yourself: the system emails them.'
  end
$$;
drop trigger tasks_agent_finance on tasks;
create trigger tasks_agent_finance after insert on tasks for each row
  when ((new.queue = 'finance' and new.task_type in ('deposit_review_sweep', 'ticket_dispute', 'recover_charge_failed', 'recover_charge_review')) or new.task_type = 'ticket_pay')
  execute function app.agent_finance_todo();

-- the open work of today goes to the agent once: the sweep, the pay To dos, the failed charges, the disputes
select app.agent_enqueue('finance', 'todo', k.id::text, k.title, app.agent_finance_steps(k.task_type) || E'\n\nThe To do (' || k.id || '): ' || coalesce(k.detail, ''), null, 2)
  from tasks k
 where k.status in ('open', 'in_progress', 'waiting')
   and k.task_type in ('deposit_review_sweep', 'ticket_pay', 'recover_charge_failed', 'ticket_dispute');
select app.ticket_regrade(now());
