-- 7581 (REQ-1363; the owner, Dec 24 2026 21:33 UTC): a partner's API key does everything an Admin does, payouts included.
--   api_keys.payouts_allowed_at / _by   "can send payouts", per key: off for every key; an Admin with two-step sign-in turns it
--                                       on on the site (server_api_key_payouts), never through the connector; gone with the key
--   issue_payout                        the connector tool: one payout id, its exact amount and a reason; preview, then confirm
--   app.payout_issue                    every refusal, then the site's own approval (app.payout_approve_in_call: the Sunday call
--                                       rule and pay_first live there) and the site's own claim (app.server_payout_claim) run
--                                       once and undone, so whatever the send step would refuse is refused here, before anything
--                                       is approved. It sends nothing: the payouts job sends what is approved, with the wallet
--                                       guard, as for a click on Owner money > Payouts.
--   program_settings.api_payout_daily_cap_cents   how much one person's keys together may issue in a day (Toronto), $50,000 at most
--   program_settings.api_payout_window   'any_day' (default, the owner's choice of Dec 25 2026) or 'call' (only around the Sunday call, as Approve on the site).
--                                       Both change only on the site, by an Admin with two-step sign-in, never through the connector
--   app.statement_paid_twice            one statement is never paid twice through a "brought forward" line: asked when a statement
--                                       is approved, when a payout is approved (site, call deck, key) and when it is claimed to be sent
--   app.payout_payee_differs            a payout goes to the owner, the person or the partner its statement, pay line or commission names
--   the rebuild                         a statement that carries an earlier one is rebuilt without it once that one's payout is with
--                                       Airwallex; Rebuild also works on a held draft that would pay something twice
--   list_payouts                        a failed payout says which payout replaced it
-- SCHEMA_MARKER 7581. No applied migration is edited.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7581: the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ what else pays, or paid, the same thing
/* Other payouts, not failed or cancelled, for what p pays for: a shared source (released ones count: a failed payout's source
   went to its replacement), the same statement, the same owner and month, the same pay line, or one person's overlapping pay period. */
create function app.payout_same_source(p payouts) returns setof payouts
language sql stable security definer set search_path = public, app, pg_temp as $$
  select q.* from payouts q
   where q.id <> p.id and q.status in ('draft', 'pending_approval', 'approved', 'sent', 'paid')
     and (exists (select 1 from payout_sources a join payout_sources b on b.source = a.source and b.source_id = a.source_id where a.payout_id = p.id and b.payout_id = q.id)
          or q.owner_statement_id = p.owner_statement_id
          or q.field_pay_line_id = p.field_pay_line_id
          or exists (select 1 from owner_statements a join owner_statements b on b.owner_id = a.owner_id and b.statement_month = a.statement_month
                      where a.id = p.owner_statement_id and b.id = q.owner_statement_id)
          or exists (select 1 from field_pay_lines a join field_pay_runs ar on ar.id = a.run_id
                       join field_pay_lines b on b.staff_id = a.staff_id join field_pay_runs br on br.id = b.run_id
                      where a.id = p.field_pay_line_id and b.id = q.field_pay_line_id and ar.period_start <= br.period_end and br.period_start <= ar.period_end))
$$;

/* What left for a statement already: sent, paid, or claimed for Airwallex (a transfer may exist). */
create function app.statement_sent_cents(p_statement uuid) returns bigint
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(sum(p.amount_cents), 0)::bigint from payouts p
   where p.owner_statement_id = p_statement and (p.status in ('sent', 'paid') or (p.status = 'approved' and p.awx_request_id is not null))
$$;

/* Why paying (or approving) this statement would pay a statement twice, and what to do; null when it would not.
   a. a later statement that is not void brings it forward: that one pays it;
   b. it brings an earlier one forward (or one that did) for more than is still unpaid on it. An unpaid earlier one, also one
      whose payout failed, was cancelled or was merged into this one, is what a "brought forward" line is for. */
create function app.statement_paid_twice(p_statement uuid) returns text
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  s owner_statements;
  n owner_statements;
  e record;
begin
  select * into s from owner_statements where id = p_statement;
  if s.id is null then return null; end if;
  -- an approved carrier counts for the month, so a statement made again after it was carried is not paid on its own either
  select c.* into n from owner_statements o join owner_statement_lines l on l.brought_forward_statement_id = o.id join owner_statements c on c.id = l.owner_statement_id
   where o.owner_id = s.owner_id and o.statement_month = s.statement_month and c.id <> s.id
     and (c.status not in ('draft', 'void') or (c.status = 'draft' and o.id = s.id))
   order by c.status = 'draft', c.statement_month desc limit 1;
  if n.id is not null then
    return format('Statement %s is brought forward to statement %s and is paid there, not on its own. %s', s.statement_number, n.statement_number,
      case when n.status = 'draft' then format('Approve %s instead.', n.statement_number) else 'Cancel this payout; a correction goes on the next statement.' end);
  end if;
  for e in
    with recursive c as (
      select l.brought_forward_statement_id as id, l.amount_cents, 1 as deep from owner_statement_lines l where l.owner_statement_id = s.id and l.brought_forward_statement_id is not null
      union all
      select l.brought_forward_statement_id, l.amount_cents, c.deep + 1 from c join owner_statement_lines l on l.owner_statement_id = c.id
       where l.brought_forward_statement_id is not null and c.deep < 24)
    select x.*, app.statement_sent_cents(x.id) as sent, exists (select 1 from payouts q where q.owner_statement_id = x.id and q.status in ('draft', 'pending_approval', 'approved')) as waits
      from (select o.id, o.statement_number, o.status, o.payout_cents, sum(c.amount_cents) as carried from c join owner_statements o on o.id = c.id group by o.id) x
     order by x.statement_number
  loop
    if e.status <> 'approved' or e.carried > e.payout_cents - e.sent then
      return format('Statement %s brings forward %s, %s. %s', s.statement_number, e.statement_number,
        case when e.status = 'void' then 'which was made again since' when e.sent > 0 or e.status = 'paid' then 'which is already paid or on its way to the bank' else 'for more than is still unpaid on it' end,
        case when s.status = 'draft' then format('Press Rebuild on %s: that line goes away. Then approve it.', s.statement_number)
             else format('Press Reissue on %s: it is made again without that line.', s.statement_number) end);
    end if;
    -- approving a draft takes the earlier payout away; after that the earlier one may not have a payout of its own
    if s.status <> 'draft' and e.waits then
      return format('Statement %s brings forward %s, which has a payout of its own waiting. Cancel that payout on Owner money > Payouts first.', s.statement_number, e.statement_number);
    end if;
  end loop;
  return null;
end $$;

/* The payout goes to somebody else than what it pays for names (or its statement or pay line is another one). */
create function app.payout_payee_differs(p payouts) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (select 1 from owner_statements x where x.id = p.owner_statement_id and x.owner_id is distinct from p.owner_id)
      or exists (select 1 from field_pay_lines x where x.id = p.field_pay_line_id and x.staff_id is distinct from p.staff_user_id)
      or exists (select 1 from payout_sources s
                  where s.payout_id = p.id and s.released_at is null
                    and not case s.source
                      when 'owner_statement' then s.source_id = p.owner_statement_id
                      when 'field_pay_line' then s.source_id = p.field_pay_line_id
                      when 'partner_earning' then (select e.partner_id = p.referral_partner_id from referral_partner_earnings e where e.id = s.source_id) end is true)
$$;

/* The payout that took a failed one's place: a paid one first, then one on its way, then the newest. */
create function app.payout_replaced_by(p_id uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object('payout_id', q.id, 'status', q.status, 'amount_cents', q.amount_cents, 'paid_at', q.paid_at)
    from payouts p cross join lateral app.payout_same_source(p) q
   where p.id = p_id and p.status = 'failed'
   order by array_position(array['paid', 'sent', 'approved', 'pending_approval', 'draft'], q.status), q.created_at desc, q.id limit 1
$$;

/* What one person's keys issued since midnight in Toronto. api_calls is append only; a preview is logged under another name. */
create function app.api_payouts_today(p_user uuid) returns bigint
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(sum((c.after ->> 'amount_cents')::bigint), 0)::bigint from api_calls c
   where c.user_id = p_user and c.tool = 'issue_payout' and c.ok
     and c.created_at >= (date_trunc('day', now() at time zone 'America/Toronto') at time zone 'America/Toronto')
$$;

-- ================================================================ one payout, approved as the person whose key it is
create function app.payout_issue(p_key uuid, p_payout uuid, p_amount bigint, p_reason text, p_expect jsonb, p_commit boolean) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  k api_keys;
  r payouts;
  st owner_statements;
  s record;
  q record;
  v_bank jsonb;
  v_pinned jsonb;
  v_claim jsonb;
  v_after jsonb;
  v_today bigint;
  v_cap bigint;
  v_why text;
begin
  -- one at a time, and never while a run is being built (the same lock as app.payout_run_build)
  perform pg_advisory_xact_lock(hashtext('payout_run_build'));
  select * into k from api_keys where id = p_key for update;
  if k.id is null or k.revoked_at is not null or (k.expires_at is not null and k.expires_at <= now()) then raise exception 'This key is not valid' using errcode = '42501'; end if;
  if not app.user_is_admin(k.user_id) then raise exception 'Only an active Admin issues a payout' using errcode = '42501'; end if;
  if exists (select 1 from agent_roles where user_id = k.user_id) then raise exception 'An agent never issues a payout: a person does it in Admin' using errcode = '42501'; end if;
  if k.payouts_allowed_at is null then
    raise exception 'This key may not send payouts. An Admin allows it on the site: Admin > Settings > API access, Allow payouts next to the key.' using errcode = '42501';
  end if;

  select * into r from payouts where id = p_payout for update;
  if r.id is null then raise exception 'No payout has this id: take it from list_payouts' using errcode = 'P0002'; end if;
  if r.status = 'failed' and r.failure_reason like 'Returned after it was paid%' then
    raise exception 'This payout was paid and the bank sent it back. No run makes a new one by itself: check the payee''s bank details, then pay it again by hand.' using errcode = '23514';
  end if;
  if r.status = 'failed' then
    v_after := app.payout_replaced_by(r.id);
    if v_after is not null then
      raise exception 'This payout failed and was replaced by payout % (%): issuing it would pay twice', v_after ->> 'payout_id', v_after ->> 'status' using errcode = '23514';
    end if;
    v_why := app.statement_paid_twice(r.owner_statement_id);
    if v_why is not null then raise exception 'This payout failed. %', v_why using errcode = '23514'; end if;
    raise exception 'This payout failed. The next payout run makes a new one for what it pays for: issue that one.' using errcode = '23514';
  end if;
  if r.status not in ('draft', 'pending_approval', 'approved') then
    raise exception 'This payout is % and cannot be issued', replace(r.status, '_', ' ') using errcode = '23514';
  end if;
  if r.call_approved_at is not null or r.awx_request_id is not null then
    raise exception 'This payout is already approved: it is sent by itself' using errcode = '23514';
  end if;
  if r.requires_both_principals then raise exception 'This payout needs two Admins: approve it on Owner money > Payouts' using errcode = '23514'; end if;
  if r.currency <> 'CAD' then raise exception 'This payout is in %: pay it by hand', r.currency using errcode = '23514'; end if;
  if p_amount is distinct from r.amount_cents then
    raise exception 'The payout is %, not %: nothing was sent', app.fmt_money(r.amount_cents), coalesce(app.fmt_money(p_amount), 'an amount given') using errcode = '23514';
  end if;

  if app.payout_payee_differs(r) then
    raise exception 'The payee of this payout is not the one its statement, pay line or commission names: cancel it on Owner money > Payouts and build the run again' using errcode = '23514';
  end if;

  -- what it pays for: final, locked for this call, and paid by no other payout
  for s in select source, source_id from payout_sources where payout_id = r.id and released_at is null order by source, source_id loop
    if s.source = 'owner_statement' then perform 1 from owner_statements where id = s.source_id for update;
    elsif s.source = 'field_pay_line' then perform 1 from field_pay_lines where id = s.source_id for update;
    else perform 1 from referral_partner_earnings where id = s.source_id for update; end if;
  end loop;
  if r.owner_statement_id is not null then
    select * into st from owner_statements where id = r.owner_statement_id;
    if st.status <> 'approved' then raise exception 'Statement % is %: only an approved statement is paid out', st.statement_number, st.status using errcode = '23514'; end if;
    v_why := app.statement_paid_twice(st.id);
    if v_why is not null then raise exception '%', v_why using errcode = '23514'; end if;
  end if;
  select x.id, x.status into q from app.payout_same_source(r) x order by x.created_at desc limit 1;
  if q.id is not null then
    raise exception 'Payout % (%) is for the same thing: issuing this one would pay twice', q.id, replace(q.status, '_', ' ') using errcode = '23514';
  end if;
  if not exists (select 1 from payout_sources where payout_id = r.id and released_at is null) then
    raise exception 'This payout does not say what it pays for: approve it on Owner money > Payouts' using errcode = '23514';
  end if;

  -- whom it pays: what the site's automatic releases ask as well (6626 owners, 6683 staff)
  if r.payee_type = 'owner' then
    if (select coalesce(o.is_test, false) from owners o where o.id = r.owner_id) then raise exception 'This is a test owner' using errcode = '23514'; end if;
    if cardinality(app.owner_payout_blockers(r.owner_id)) > 0 then
      raise exception 'Waiting on the owner: %', (select string_agg(x ->> 'label', '; ') from jsonb_array_elements(app.owner_payout_waiting_on(r.owner_id)) x) using errcode = '23514';
    end if;
  elsif r.payee_type = 'field_staff' then
    if app.staff_is_test(r.staff_user_id) then raise exception 'This is a test account' using errcode = '23514'; end if;
    v_why := coalesce((select app.pay_line_problem(l) from field_pay_lines l where l.id = r.field_pay_line_id), app.academy_hours_held(r.staff_user_id));
    if v_why is not null then raise exception 'This pay is held: %', v_why using errcode = '23514'; end if;
  end if;
  v_bank := app.payout_bank(r);
  if v_bank is null then raise exception 'The payee has no Canadian bank account on file that can be paid' using errcode = '23514'; end if;

  v_pinned := jsonb_build_object('payout_id', r.id, 'payee', app.payout_payee(r) ->> 'name', 'payee_type', r.payee_type, 'for', app.payout_kind_label(r.kind),
    'statement_number', st.statement_number, 'amount_cents', r.amount_cents, 'status', r.status, 'scheduled_for', r.scheduled_for,
    'bank_last4', v_bank ->> 'account_last4', 'bank_account_id', v_bank ->> 'id',
    -- every field of the account (the number as it is stored, encrypted): an account changed in place is seen as well
    'bank_hash', encode(sha256(convert_to((v_bank - 'beneficiary_id')::text, 'UTF8')), 'hex'),
    -- an owner's and a partner's account is paid only once verified; a staff member's as entered (6683)
    'bank_verified', v_bank ->> 'account_table' <> 'staff_payout_accounts' or exists (select 1 from staff_payout_accounts a where a.id = (v_bank ->> 'id')::uuid and a.verified_at is not null),
    'sources', (select jsonb_agg(jsonb_build_object('source', x.source, 'id', x.source_id, 'amount_cents', x.amount_cents) order by x.source, x.source_id)
                  from payout_sources x where x.payout_id = r.id and x.released_at is null));
  if p_commit and p_expect is distinct from v_pinned then raise exception 'The payout changed since the preview: preview again' using errcode = '23514'; end if;

  v_today := app.api_payouts_today(k.user_id);
  v_cap := coalesce((app.settings()).api_payout_daily_cap_cents, 0);
  if v_today + r.amount_cents > v_cap then
    raise exception 'Over the daily limit: % a day for all keys of one person, % issued today. An Admin changes it in Settings > Program, or approves this one on Owner money > Payouts.',
      app.fmt_money(v_cap), app.fmt_money(v_today) using errcode = '23514';
  end if;

  begin
    -- "any day" (an Admin's setting) lifts the call window and nothing else
    perform set_config('app.payout_any_day', case when (app.settings()).api_payout_window = 'any_day' then 'on' else '' end, true);
    perform app.payout_approve_in_call(k.user_id, r.id, app.payout_call_deck(now()));
    perform set_config('app.payout_any_day', '', true);
    begin
      -- the send step's own checks (holds, switches, sources, amount), as on its due date; undone at once
      update payouts set scheduled_for = least(scheduled_for, app.today()) where id = r.id;
      v_claim := app.server_payout_claim(r.id);
      raise exception 'dry' using errcode = 'RB581';
    exception when sqlstate 'RB581' then null;
    end;
    if not coalesce((v_claim ->> 'ok')::boolean, false) then raise exception 'Not issued: %', coalesce(v_claim ->> 'reason', 'the send step refused it') using errcode = '23514'; end if;
    select jsonb_build_object('status', x.status, 'amount_cents', x.amount_cents, 'approved_at', x.call_approved_at, 'scheduled_for', x.scheduled_for) into v_after from payouts x where x.id = r.id;
    if not p_commit then raise exception 'preview' using errcode = 'RB582'; end if;
  exception when sqlstate 'RB582' then null;   -- a preview: the approval is undone
  end;
  if p_commit then
    insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
    values (k.user_id, 'payout_issued_by_key', 'payouts', r.id::text, v_pinned, v_after || jsonb_build_object('key_id', k.id, 'key', k.name, 'reason', p_reason, 'window', (app.settings()).api_payout_window, 'req', 'REQ-1363'));
  end if;
  return jsonb_build_object('pinned', v_pinned, 'after', v_after, 'issued_today_cents', v_today, 'daily_limit_cents', v_cap);
end $$;

-- ================================================================ the connector
create function app.payout_issue_api(p_hash text, p_args jsonb, p_client text) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  c_tool constant text := 'issue_payout';
  a jsonb := case when jsonb_typeof(p_args) = 'object' then p_args else '{}'::jsonb end;
  v_args jsonb := a - 'confirm' - 'preview_id';
  chk jsonb := app.api_key_check(p_hash, 'admin:write', c_tool, v_args, p_client);
  k api_keys;
  v_confirm boolean;
  v_id uuid := app.sr_uuid(a ->> 'payout_id');
  v_reason text := btrim(coalesce(a ->> 'reason', ''));
  pv api_previews;
  v_run jsonb;
  v_result jsonb;
begin
  if not (chk ->> 'ok')::boolean then return chk; end if;
  k := jsonb_populate_record(null::api_keys, chk -> 'key');
  perform app.door_begin(k.user_id, 'aal2');
  begin
    v_confirm := coalesce((a ->> 'confirm')::boolean, false);
    if v_id is null then raise exception 'payout_id: the id of one payout (list_payouts)' using errcode = '22023'; end if;
    if coalesce(v_args ->> 'amount_cents', '') !~ '^[1-9][0-9]{0,9}$' then raise exception 'amount_cents: the exact amount of the payout, in cents' using errcode = '22023'; end if;
    if length(v_reason) not between 5 and 500 then raise exception 'reason: why this payout goes now (5 to 500 characters)' using errcode = '22023'; end if;
    if not v_confirm then
      v_run := app.payout_issue(k.id, v_id, (v_args ->> 'amount_cents')::bigint, v_reason, null, false);
      insert into api_previews (key_id, user_id, tool, args, before, after) values (k.id, k.user_id, c_tool, v_args, v_run -> 'pinned', v_run -> 'after') returning * into pv;
      v_result := jsonb_build_object('preview', true, 'preview_id', pv.id, 'tool', c_tool, 'expires_at', pv.created_at + interval '10 minutes',
        'payout', (v_run -> 'pinned') - 'bank_account_id' - 'bank_hash', 'issued_today_cents', v_run -> 'issued_today_cents', 'daily_limit_cents', v_run -> 'daily_limit_cents',
        'will_do', format('Approve the payout of %s to %s (account ending %s%s). The site then sends it by itself%s. It cannot be called back.', app.fmt_money((v_run #>> '{pinned,amount_cents}')::numeric),
                          coalesce(v_run #>> '{pinned,payee}', 'the payee'), v_run #>> '{pinned,bank_last4}',
                          case when (v_run #>> '{pinned,bank_verified}')::boolean then '' else ', pay details not verified yet' end,
                          case when (v_run #>> '{pinned,scheduled_for}')::date > app.today() then ' on ' || to_char((v_run #>> '{pinned,scheduled_for}')::date, 'FMMonth FMDD') else ' within minutes' end),
        'next', 'Nothing was changed. To do it, call this tool again with exactly the same arguments plus "confirm": true and "preview_id": "' || pv.id || '".');
    else
      select * into pv from api_previews where id = app.sr_uuid(a ->> 'preview_id') for update;
      if pv.id is null or pv.key_id <> k.id or pv.tool <> c_tool then raise exception 'Preview first: call without confirm, then confirm with its preview_id' using errcode = '22023'; end if;
      if pv.used_at is not null then raise exception 'This preview was already used: preview again' using errcode = '22023'; end if;
      if pv.created_at < now() - interval '10 minutes' then raise exception 'This preview is more than 10 minutes old: preview again' using errcode = '22023'; end if;
      if pv.args is distinct from v_args then raise exception 'The arguments differ from the preview: preview again with these' using errcode = '22023'; end if;
      v_run := app.payout_issue(k.id, v_id, (v_args ->> 'amount_cents')::bigint, v_reason, pv.before, true);
      update api_previews set used_at = now() where id = pv.id;
      v_result := jsonb_build_object('done', true, 'tool', c_tool, 'payout', ((v_run -> 'pinned') - 'bank_account_id' - 'bank_hash') || (v_run -> 'after'),
        'next', 'Approved, not sent yet: the site sends it by itself. list_payouts shows sent, then paid.');
    end if;
  exception when others then
    insert into api_calls (key_id, user_id, tool, target, args, ok, error, client) values (k.id, k.user_id, c_tool, v_id::text, v_args, false, left(sqlerrm, 500), left(p_client, 64));
    return jsonb_build_object('ok', false, 'status', case sqlstate when 'P0002' then 404 when '42501' then 403 else 400 end, 'error', regexp_replace(sqlerrm, '^.*?ERROR:\s*', ''));
  end;
  insert into api_calls (key_id, user_id, tool, target, args, before, after, ok, client)
  values (k.id, k.user_id, case when v_confirm then c_tool else c_tool || ':preview' end, v_id::text, v_args, v_run -> 'pinned', v_run -> 'after', true, left(p_client, 64));
  return jsonb_build_object('ok', true, 'result', v_result);
end $$;

do $do$
begin
  -- 7564 may have wrapped the body before or after 7555: the one that has the line is the one to change
  perform pg_temp.patch_fn((select p.oid::regprocedure from pg_proc p where p.oid in (to_regprocedure('app.api_call_pre7564(text, text, jsonb, text)'), 'app.api_call(text, text, jsonb, text)'::regprocedure)
                              and position('if p_tool in (''list_supplier_quotes''' in p.prosrc) > 0 limit 1), $o$  if p_tool in ('list_supplier_quotes',$o$,
    $n$  if p_tool = 'issue_payout' then return app.payout_issue_api(p_hash, p_args, p_client); end if;
  if p_tool in ('list_supplier_quotes',$n$);
  -- no agent key, not even for the preview: the rule sits in agent_guard, or in the body 7562 wrapped
  perform pg_temp.patch_fn(coalesce(to_regprocedure('app.agent_guard_pre7562(text, text, boolean)'), 'app.agent_guard(text, text, boolean)'::regprocedure), $o$if p_tool = 'chauffeur_booking' and$o$, $n$if p_tool in ('chauffeur_booking', 'issue_payout') and$n$);
  perform pg_temp.patch_fn('app.api_row(text, uuid)', $o$  return app.api_row_pre6560(p_tool, p_id);$o$,
    $n$  if p_tool = 'list_payouts' then
    return app.api_row_pre6560(p_tool, p_id) || coalesce((select jsonb_build_object('failure_reason', p.failure_reason, 'replaced_by', app.payout_replaced_by(p.id)) from payouts p where p.id = p_id and p.status = 'failed'), '{}'::jsonb);
  end if;
  return app.api_row_pre6560(p_tool, p_id);$n$);
  perform pg_temp.patch_fn('app.api_access_view(uuid)', $o$'scopes', k.scopes,$o$,
    $n$'scopes', k.scopes, 'payouts', k.payouts_allowed_at is not null and not app.api_key_is_agent(k.user_id),
                        'payouts_possible', 'admin:write' = any (k.scopes) and not app.api_key_is_agent(k.user_id),$n$);
end $do$;

-- ================================================================ the same two checks on the site: approve a statement, approve a payout, send
create or replace function app.approve_owner_statement(p_statement uuid, p_admin uuid) returns uuid
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_payout uuid;
  v_why text;
begin
  -- the payouts of what it brings forward are locked first: none of them is claimed to be sent between this check and their cancelling
  perform 1 from payouts p where p.owner_statement_id in (select l.brought_forward_statement_id from owner_statement_lines l where l.owner_statement_id = p_statement) order by p.id for update;
  if exists (select 1 from owner_statements where id = p_statement and status = 'draft') then
    v_why := app.statement_paid_twice(p_statement);
    if v_why is not null then raise exception '%', v_why using errcode = '23514'; end if;
  end if;
  v_payout := app.approve_owner_statement_pre7420(p_statement, p_admin);
  perform app.payout_tie_statement(p_statement);
  return v_payout;
end $$;

do $do$
declare c_sent constant text := $o$select sum(p.amount_cents) from payouts p
                                     where p.owner_statement_id = s.id and p.status in ('sent', 'paid')$o$;
begin
  -- Approve on Owner money > Payouts, the call deck and issue_payout
  perform pg_temp.patch_fn('app.payout_approve_in_call(uuid, uuid, uuid)', $o$declare
  s owner_statements;$o$, $n$declare
  r payouts;
  s owner_statements;$n$);
  perform pg_temp.patch_fn('app.payout_approve_in_call(uuid, uuid, uuid)', $o$begin
  select st.* into s$o$, $n$begin
  perform app.assert_admin(p_by);
  select * into r from payouts where id = p_id;
  if r.status in ('draft', 'pending_approval', 'approved') and r.call_approved_at is null then
    if app.payout_payee_differs(r) then
      raise exception 'The payee of this payout is not the one its statement, pay line or commission names: cancel it and build the run again' using errcode = '23514';
    end if;
    v_open := app.statement_paid_twice(r.owner_statement_id);
    if v_open is not null then raise exception '%', v_open using errcode = '23514'; end if;
  end if;
  select st.* into s$n$);
  perform pg_temp.patch_fn('app.payout_approve_in_call_pre6613(uuid, uuid, uuid)', $o$  if p_deck is null then$o$,
    $n$  if p_deck is null and coalesce(current_setting('app.payout_any_day', true), '') <> 'on' then   -- 7581: set by app.payout_issue only$n$);
  -- the send step. A payout already claimed is asked about its payee only: a transfer may exist, and its answer must be recorded
  perform pg_temp.patch_fn('app.server_payout_claim_pre7316(uuid)', $o$  end loop;
  update payouts set awx_request_id$o$, $n$  end loop;
  if app.payout_payee_differs(r) then
    return jsonb_build_object('ok', false, 'reason', 'Not sent: the payee is not the one its statement, pay line or commission names. Cancel this payout and build the run again.');
  end if;
  if r.awx_request_id is null then
    v_bad := app.statement_paid_twice(r.owner_statement_id);
    if v_bad is not null then
      perform app.payout_alert(r, format('Payout held: %s, %s', coalesce(app.payout_payee(r) ->> 'name', 'a payee'), app.fmt_money(r.amount_cents)), 'It would be paid twice. ' || v_bad);
      return jsonb_build_object('ok', false, 'reason', 'It would be paid twice. ' || v_bad);
    end if;
  end if;
  update payouts set awx_request_id$n$);
  -- the rebuild: a payout claimed for Airwallex is no longer unpaid, so the line goes away (it was dropped only once sent)
  perform pg_temp.patch_fn('app.owner_unpaid_statements(uuid, date)', 'coalesce((' || c_sent || '), 0)', 'app.statement_sent_cents(s.id)');
  -- a held draft is kept as the chart shows it, but for Rebuild when it would pay a statement twice (it stays held)
  perform pg_temp.patch_fn('app.build_owner_statement(uuid, date, uuid)', $o$  if v_held is not null then return v_held; end if;$o$,
    $n$  if v_held is not null and p_by is not null and app.statement_paid_twice(v_held) is not null then
    update owner_statements set held_at = null where id = v_held;
    perform app.build_owner_statement_pre7357(p_owner, p_month, p_by);
    update owner_statements set held_at = now() where id = v_held;
  end if;
  if v_held is not null then return v_held; end if;$n$);
  -- a statement already brought forward is corrected where it is paid, never made again beside it
  perform pg_temp.patch_fn('app.reissue_owner_statement(uuid, uuid, text)', $o$  update payouts set status = 'cancelled', failure_reason = 'statement reissued: ' || p_reason$o$,
    $n$  if app.payout_carrier(p_statement) is not null then
    raise exception 'Statement % was brought forward to statement % and is paid there: reissue that one, or put the correction on the next statement',
      st.statement_number, (select statement_number from owner_statements where id = app.payout_carrier(p_statement)) using errcode = '23514';
  end if;
  update payouts set status = 'cancelled', failure_reason = 'statement reissued: ' || p_reason$n$);
  -- the two settings below: never through the connector, whatever its list of keys says
  perform pg_temp.patch_fn('app.setting_screen_only(text)', $o$|direct_deposit.*)$o$, $n$|direct_deposit.*|api_payout_.*)$n$);
  perform pg_temp.patch_fn('app.api_access_view(uuid)', $o$'per_minute', (app.settings()).api_calls_per_minute,$o$,
    $n$'per_minute', (app.settings()).api_calls_per_minute, 'payout_window', (app.settings()).api_payout_window,$n$);
end $do$;

-- ================================================================ "can send payouts": the site only
create function app.api_key_is_agent(p_user uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$ select exists (select 1 from agent_roles where user_id = p_user) $$;

create function app.api_key_payouts(p_admin uuid, p_aal text, p_id uuid, p_on boolean) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare k api_keys;
begin
  if p_on is null then raise exception 'On or off' using errcode = '22023'; end if;
  if not app.user_is_admin(p_admin) then raise exception 'Only an Admin may do this' using errcode = '42501'; end if;
  perform app.door_begin(p_admin, p_aal);
  if p_on and p_aal is distinct from 'aal2' then raise exception 'Sign in with two-step sign-in first' using errcode = '42501'; end if;
  select * into k from api_keys where id = p_id for update;
  if k.id is null or k.revoked_at is not null then raise exception 'No working key with this id' using errcode = 'P0002'; end if;
  if p_on then
    if app.api_key_is_agent(k.user_id) or app.api_key_is_agent(p_admin) then raise exception 'An agent''s key never sends payouts' using errcode = '42501'; end if;
    if not app.user_is_admin(k.user_id) then raise exception 'This key''s person is not an active Admin' using errcode = '42501'; end if;
    if not ('admin:write' = any (k.scopes)) then raise exception 'This key cannot act as the Admin: make a key with Everything first' using errcode = '22023'; end if;
  end if;
  update api_keys set payouts_allowed_at = case when p_on then coalesce(payouts_allowed_at, now()) end, payouts_allowed_by = case when p_on then coalesce(payouts_allowed_by, p_admin) end where id = k.id;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
  values (p_admin, 'api_key_payouts', 'api_keys', k.id::text, jsonb_build_object('can_send_payouts', k.payouts_allowed_at is not null), jsonb_build_object('can_send_payouts', p_on, 'key', k.name));
  return jsonb_build_object('id', k.id, 'payouts', p_on);
end $$;
create function public.server_api_key_payouts(p_admin uuid, p_aal text, p_id uuid, p_on boolean) returns jsonb
language sql security definer set search_path = public, app, pg_temp as $$ select app.api_key_payouts(p_admin, p_aal, p_id, p_on) $$;

/* The permission goes with the key, whoever revokes it, and no key is ever made with it. */
create function app.api_keys_payouts_off() returns trigger
language plpgsql set search_path = public, app, pg_temp as $$
begin
  if tg_op = 'INSERT' or new.revoked_at is not null then new.payouts_allowed_at := null; new.payouts_allowed_by := null; end if;
  return new;
end $$;

/* The daily limit and the window change only with two-step sign-in, whoever writes them (no person: a migration or a job). */
create function app.program_settings_api_payouts() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare was program_settings;
begin
  if tg_op = 'UPDATE' then was := old;
  else select * into was from program_settings where effective_from <= new.effective_from order by effective_from desc limit 1; end if;
  if was.id is not null and (new.api_payout_daily_cap_cents, new.api_payout_window) is distinct from (was.api_payout_daily_cap_cents, was.api_payout_window)
     and app.uid() is not null and app.session_aal() is distinct from 'aal2' then
    raise exception 'Sign in with two-step sign-in first: this setting decides how API keys send payouts' using errcode = '42501';
  end if;
  return new;
end $$;

-- ================================================================ privileges: the server only
do $$
declare f regprocedure;
begin
  for f in select oid::regprocedure from pg_proc where (pronamespace = 'app'::regnamespace and proname in ('payout_same_source', 'statement_sent_cents', 'statement_paid_twice', 'payout_payee_differs', 'program_settings_api_payouts', 'payout_replaced_by', 'api_payouts_today', 'payout_issue',
      'payout_issue_api', 'api_key_is_agent', 'api_key_payouts', 'api_keys_payouts_off')) or (pronamespace = 'public'::regnamespace and proname = 'server_api_key_payouts') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- ================================================================ the columns, last (locks)
alter table api_keys
  add column payouts_allowed_at timestamptz,
  add column payouts_allowed_by uuid references users (id),
  add constraint api_keys_payouts_check check ((payouts_allowed_at is null) = (payouts_allowed_by is null));
create index api_keys_payouts_allowed_by_fk on api_keys (payouts_allowed_by) where payouts_allowed_by is not null;
comment on column api_keys.payouts_allowed_at is 'REQ-1363 (7581): an Admin allowed this key to issue payouts (issue_payout). Empty: it may not. Set on the site only.';
create trigger api_keys_payouts_off before insert or update on api_keys for each row execute function app.api_keys_payouts_off();
alter table program_settings
  add column api_payout_daily_cap_cents bigint not null default 500000 check (api_payout_daily_cap_cents between 0 and 5000000),
  add column api_payout_window text not null default 'any_day' check (api_payout_window in ('call', 'any_day'));
comment on column program_settings.api_payout_daily_cap_cents is 'REQ-1363 (7581): the most all API keys of one person may issue in payouts in a day (Toronto). 0: none. Two-step sign-in, on the site only.';
comment on column program_settings.api_payout_window is 'REQ-1363 (7581): when a key may issue payouts. call: only around the Sunday Admin call. any_day: any day, every other check stays. Two-step sign-in, on the site only.';
create trigger program_settings_api_payouts before insert or update on program_settings for each row execute function app.program_settings_api_payouts();
select set_config('app.settings_gen', gen_random_uuid()::text, true);
