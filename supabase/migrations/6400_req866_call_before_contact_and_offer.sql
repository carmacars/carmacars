-- 6400 (REQ-866, REQ-869, REQ-870, REQ-871): a salesperson calls before they message, and claims and calls before they offer.
--
-- The owner:
--   REQ-869 (Dec 7): "Staff should not be able to message leads until they have attempted to call them".
--   REQ-870 (Dec 7): "Staff can send offer from requests and offers without calling them and claiming them, that's wrong."
--   REQ-866 (Dec 7): "salespeople aren't able to message or offer or do anything until they do the call stuff that we've discussed, right?"
--   REQ-871 (Dec 7): "When staff are working on a request or lead, the lead claim and lead contacting options should be there too".
--
-- What 5770 left open (found Dec 11):
--   1. A text or an email to a lead needed only the claim, never a call. Now it needs one call attempt first (a call that rang, even
--      unanswered; the lead page's Call button or the business line). A customer who texted us after the lead or request came in may
--      be answered at once.
--   2. A text to a person with an open request (no lead row) needed nothing. Same rule now.
--   3. Answering a request (offer, ask a question) passed when nobody held the request: only a claim held by someone else stopped it.
--      A salesperson now holds the claim first (it is taken when they open the request to answer it).
--   4. Admin > Create an offer (app.staff_offer_create) skipped the call rule for everyone. It now skips it only for a person the site
--      has no record of (no renter with that email or mobile); an existing renter needs the call first like a request does.
-- Who is asked: Sales staff who are not Admins and do not take call holds (customer service, Fleet), as in 5770.
-- The screens read call_first (leads) and call_needed, call_tried (requests) so the buttons say why they are off.
-- No applied migration is edited: functions are patched in place (refusing when the text is not found) or wrapped.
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
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '6400: the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ who is asked
create function app.sales_gated(p_by uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select p_by is not null and not coalesce(app.user_is_admin(p_by), false) and coalesce(app.user_va_has(p_by, 'sales'), false)
     and app.lead_hold_role(p_by) is null
$$;

-- true when the staff member called (or tried to call) the person: a call logged on the lead, or a call out from the business line
-- or the site's Call button to the lead, the renter or the number. Calls that never started do not count.
create function app.call_attempted(p_by uuid, p_lead uuid, p_renter uuid, p_number text, p_since timestamptz default '-infinity') returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (select 1 from lead_contacts c where c.lead_id = p_lead and c.by_user = p_by and c.channel = 'call' and c.at >= p_since)
      or exists (
        select 1 from phone_activity a left join phone_threads t on t.id = a.thread_id
         where a.kind = 'call' and a.direction = 'out' and coalesce(a.sent_by, a.staff_user_id) = p_by and a.started_at >= p_since
           and coalesce(a.status, '') not like 'not started%'
           and ((p_lead is not null and coalesce(a.lead_id, t.lead_id) = p_lead)
                or (p_renter is not null and coalesce(a.renter_id, t.renter_id) = p_renter)
                or (app.phone_e164(p_number) is not null and t.number = app.phone_e164(p_number))))
$$;

-- true when this salesperson may not yet text or email the person: they hold an open lead or an open request, have not tried to
-- call, and the person has not texted us since it came in
create function app.contact_blocked(p_by uuid, p_lead uuid, p_renter uuid, p_number text) returns boolean
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  l leads;
  v_req bookings;
  v_since timestamptz;
  v_num text;
begin
  if not app.sales_gated(p_by) then return false; end if;
  if p_lead is not null then select * into l from leads x where x.id = p_lead and x.handled_at is null and x.status in ('new', 'contacted', 'qualified') and coalesce(x.sales_outcome, '') not in ('won', 'lost'); end if;
  if p_renter is not null then select * into v_req from bookings b where b.renter_id = p_renter and b.status = 'requested' order by b.requested_at desc nulls last limit 1; end if;
  if l.id is null and v_req.id is null then return false; end if;
  v_since := least(coalesce(l.created_at, 'infinity'::timestamptz), coalesce(v_req.requested_at, 'infinity'::timestamptz));
  v_num := coalesce(app.phone_e164(p_number), app.phone_e164(l.phone), app.phone_e164((select r.mobile from renters r where r.id = p_renter)));
  if exists (select 1 from phone_activity a join phone_threads t on t.id = a.thread_id
              where a.kind = 'text' and a.direction = 'in' and a.started_at >= v_since
                and (t.number = v_num or (l.id is not null and a.lead_id = l.id) or (p_renter is not null and a.renter_id = p_renter))) then return false; end if;
  return not app.call_attempted(p_by, l.id, p_renter, v_num);
end $$;

create function app.contact_call_guard(p_by uuid, p_lead uuid, p_renter uuid, p_number text) returns void
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if app.contact_blocked(p_by, p_lead, p_renter, p_number) then
    raise exception 'Call them first: an attempt counts, even if they do not answer. Then you can text or email them.' using errcode = '23514';
  end if;
end $$;
revoke all on function app.sales_gated(uuid), app.call_attempted(uuid, uuid, uuid, text, timestamptz), app.contact_blocked(uuid, uuid, uuid, text), app.contact_call_guard(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function app.sales_gated(uuid), app.call_attempted(uuid, uuid, uuid, text, timestamptz), app.contact_blocked(uuid, uuid, uuid, text), app.contact_call_guard(uuid, uuid, uuid, text) to service_role;

-- ================================================================ 1. a text or an email to a lead
select pg_temp.patch_fn('app.lead_contact(uuid, jsonb)'::regprocedure,
  '  if v_ch <> ''note'' then perform app.lead_claim_guard(p_by, l.id); end if;   -- 5770 (REQ-562)
',
  '  if v_ch <> ''note'' then perform app.lead_claim_guard(p_by, l.id); end if;   -- 5770 (REQ-562)
  if v_ch in (''text'', ''email'') then perform app.contact_call_guard(p_by, l.id, null, l.phone); end if;   -- 6400 (REQ-869)
');

-- ================================================================ 2. a text from the thread (the lead, or a person with an open request)
select pg_temp.patch_fn('app.phone_staff_do(uuid, text, jsonb)'::regprocedure,
  '    perform app.lead_claim_guard(p_by, app.lead_hold_target(t.lead_id, t.number, t.renter_id));   -- 5770 (REQ-562)
',
  '    perform app.lead_claim_guard(p_by, app.lead_hold_target(t.lead_id, t.number, t.renter_id));   -- 5770 (REQ-562)
    perform app.contact_call_guard(p_by, app.lead_hold_target(t.lead_id, t.number, t.renter_id), t.renter_id, t.number);   -- 6400 (REQ-869)
');

-- ================================================================ 3. answering a request needs the claim
select pg_temp.patch_fn('app.request_answer_guard(uuid, uuid, text, integer)'::regprocedure,
  '    if c.booking_id is not null and c.claimed_by <> p_user and not app.offer_override_on() then',
  '    if p_kind in (''offer'', ''ask_info'') and c.booking_id is null and app.sales_gated(p_user) then
      raise exception ''Claim this request first (it is taken when you open it to answer it), then call the customer, then send your answer.'' using errcode = ''23514'';   -- 6400 (REQ-870)
    end if;
    if c.booking_id is not null and c.claimed_by <> p_user and not app.offer_override_on() then');

-- ================================================================ 4. Create an offer for a renter the site knows needs the call first
select pg_temp.patch_fn('app.staff_offer_create(uuid, jsonb)'::regprocedure,
  '  perform set_config(''app.skip_call_gate'', ''on'', true);
  v := app.staff_offer_create_pre5770(p_by, p);',
  '  -- 6400 (REQ-870): only a person the site has no record of (no renter id, no renter with that email or mobile) skips the call rule
  if nullif(p ->> ''renter_id'', '''') is null
     and not exists (select 1 from renters r
                      where (nullif(btrim(p #>> ''{renter,email}''), '''') is not null and lower(r.email) = lower(btrim(p #>> ''{renter,email}'')))
                         or (app.phone_e164(p #>> ''{renter,mobile}'') is not null and app.phone_e164(r.mobile) = app.phone_e164(p #>> ''{renter,mobile}''))) then
    perform set_config(''app.skip_call_gate'', ''on'', true);
  end if;
  v := app.staff_offer_create_pre5770(p_by, p);');

-- ================================================================ the screens: why the buttons are off
-- lead cards and page: call_first = the viewer must call before Text and Email
alter function app.sl_row(leads, uuid) rename to sl_row_pre6400;
create function app.sl_row(l leads, p_by uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.sl_row_pre6400(l, p_by) || jsonb_build_object('call_first', app.contact_blocked(p_by, l.id, null, l.phone))
$$;
select pg_temp.copy_grants('app.sl_row(leads, uuid)'::regprocedure, 'app.sl_row_pre6400(leads, uuid)'::regprocedure);

-- request state: call_needed = the first offer waits for a call that connects or two calls; call_tried = the viewer may text or email
alter function app.request_claim_state(uuid, uuid) rename to request_claim_state_pre6400;
create function app.request_claim_state(p_booking uuid, p_viewer uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.request_claim_state_pre6400(p_booking, p_viewer) || jsonb_build_object(
    'call_needed', coalesce(b.status = 'requested' and b.current_offer_version is null and b.renter_id is not null and app.sales_gated(p_viewer)
                            and not app.sales_call_ok(p_viewer, b.renter_id), false),
    'text_blocked', coalesce(b.status = 'requested' and app.contact_blocked(p_viewer, null, b.renter_id, null), false))
    from bookings b where b.id = p_booking
$$;
select pg_temp.copy_grants('app.request_claim_state(uuid, uuid)'::regprocedure, 'app.request_claim_state_pre6400(uuid, uuid)'::regprocedure);
