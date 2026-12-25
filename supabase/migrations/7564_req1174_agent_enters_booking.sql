-- 7564 (REQ-1174, owner Dec 15 2026: "every time there is a booking that has to be input, I don't know where to message to tell the
-- agents to get it done"): he types one line in Tell an agent (7224) or on WhatsApp (7294), and the Sales agent enters the booking.
-- No role could use add_rental before, so the agent could only hand it back.
--   1. The words: "book ...", "enter a booking", "add a rental" from staff go to Sales, also when they name a deposit or a pickup.
--      A customer's words are routed as before.
--   2. app.agent_guard: an agent may use add_rental only as the Sales agent, and only while every item it runs was written by an
--      Admin: Tell an agent or Talk to this agent by an active Admin account that is no agent, or a WhatsApp message from a listed
--      owner number that is also the phone of that Admin's account. The preview is refused too. record_past_trip stays with people:
--      it passes over the handover checks (add_rental enters a rental already over by itself).
--   3. app.api_call holds the agent's add_rental to the plain fields: no payment or deposit recorded, no deposit changed, no fee,
--      notice, overlap, insurance policy or calendar rule passed over, no price of zero, no payment link (it accepts for the
--      renter). A person already on file is reused.
--   4. app.agent_wa_inbound: the request is asked by the Admin whose phone it came from (before: always the oldest Admin account).
-- No applied migration is edited: live functions are patched or wrapped. SCHEMA_MARKER stays 7580.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7564: the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ 1. the words
create function app.agent_books(p_text text) returns boolean
language sql immutable as $$
  select coalesce(p_text ~* '^\W*((please|pls|hi|hey|hello|can you|could you|i need you to)\W+)*book\M(?!\s+((a|an|the|this|that|his|her|their)\s+)?(detail|tow|repair|service|oil|inspection|shop|mechanic|clean|car ?wash|appointment|meeting|call|field))'
    or p_text ~* '\m(enter|add|input|put in|create|make|log|record|register)\s+((a|an|the|this|that|new|past|another|one|following|phone)\s+)*(booking|rental|reservation)\M(?!\s+(fee|charge|note|payment|deposit|photo|discount|day|toll|ticket|invoice))'
    or p_text ~* '\m(booking|rental|reservation)\s+((that|which)\s+)?((has|have|needs?)\s+)?to\s+(be\s+)?(enter|add|input|put in)'
    or p_text ~* '^\W*(new\s+)?(booking|rental|reservation)\s*[:,-]', false)
$$;
create or replace function app.agent_role_from(p_text text, p_customer boolean) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when not p_customer and app.agent_books(p_text) then 'sales'
              when x.r = 'field' and (p_customer or not exists (select 1 from agent_roles a where a.role = 'field' and a.enabled and a.user_id is not null)) then 'fleet' else x.r end
    from (select app.agent_role_for(p_text) as r) x
$$;

-- ================================================================ 2. who wrote the item the agent runs
create function app.agent_item_by_admin(p_agent uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  -- every running item, not only the newest: with two runs at once nobody can tell which one asked
  select coalesce(bool_and(app.user_is_admin(e.asked_by) and not exists (select 1 from agent_roles r where r.user_id = e.asked_by)
           and (e.source = 'staff'
                or (e.source = 'whatsapp' and exists (select 1 from agent_wa_contacts c join users u on u.id = e.asked_by
                                                       where c.active and c.phone = e.reply_phone and app.phone_e164(u.phone) = c.phone)))), false)
    from agent_escalations e where e.claimed_by = p_agent and e.status = 'running'
$$;

alter function app.agent_guard(text, text, boolean) rename to agent_guard_pre7564;
create function app.agent_guard(p_hash text, p_tool text, p_confirm boolean) returns text
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare r agent_roles;
begin
  if p_tool in ('add_rental', 'record_past_trip') then
    select ar.* into r from api_keys k join agent_roles ar on ar.user_id = k.user_id where k.key_hash = p_hash and k.revoked_at is null limit 1;
    if r.role is not null and p_tool = 'record_past_trip' then
      return 'This tool is not allowed for an agent: a person does it in Admin.';
    end if;
    if r.role is not null and r.role <> 'sales' then
      return 'Only the Sales agent enters a booking, for an Admin who asked for it. Hand this back to a person.';
    end if;
    if r.role is not null and not app.agent_item_by_admin(r.user_id) then
      return 'A booking is entered only when an Admin asked for it, in Tell an agent or by WhatsApp from the phone number on their Admin account. This request is not one. For a customer, prepare an offer instead; otherwise hand it back to a person.';
    end if;
  end if;
  return app.agent_guard_pre7564(p_hash, p_tool, p_confirm);
end $$;

-- ================================================================ 3. what the agent may fill in
create function app.agent_rental_problem(p jsonb) returns text
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_bad text;
  v_mail text := lower(nullif(btrim(p #>> '{renter,email}'), ''));
  v_tel text := app.phone_e164(p #>> '{renter,mobile}');
  v_renter uuid;
begin
  select string_agg(k, ', ' order by k) into v_bad from jsonb_object_keys(p) k
   where k not in ('confirm', 'preview_id', 'renter_id', 'renter', 'vehicle_id', 'pickup_at', 'return_at', 'coverage_option', 'payment', 'rental_charge_cents', 'price_reason', 'price_tax',
                   'pickup_place', 'return_place', 'pickup_location', 'return_location', 'pickup_method', 'return_method', 'extras', 'source', 'source_note', 'note', 'do_not_email');
  if v_bad is not null then
    return 'An agent enters a booking without ' || v_bad || ': payments, deposits, fees, discounts and any rule passed over are a person''s, in Admin. Leave it out and say so in your answer.';
  end if;
  -- mode link is refused too: it accepts the offer in the renter's place (app.approve_offer), and only the renter accepts (REQ-128)
  if p ? 'payment' and p -> 'payment' not in ('{}'::jsonb, '{"mode": "unpaid"}'::jsonb) then
    return 'An agent enters a booking unpaid: use payment {"mode": "unpaid"}. A person records what was paid or sends the payment link: say that in your answer.';
  end if;
  if p ? 'rental_charge_cents' and coalesce(p ->> 'rental_charge_cents', '') !~ '^[1-9][0-9]{0,8}$' then
    return 'rental_charge_cents is the price the Admin gave, in cents and above zero. Leave it out for the car''s own rates.';
  end if;
  if nullif(p ->> 'renter_id', '') is null then
    select x.id into v_renter from renters x left join users u on u.id = x.user_id
     where x.merged_into is null and (lower(btrim(coalesce(x.email, u.email))) = v_mail or app.phone_e164(x.mobile) = v_tel)
     order by (lower(btrim(coalesce(x.email, u.email))) = v_mail) desc nulls last, x.created_at desc limit 1;
    if v_renter is not null then
      return 'A renter with that email or phone is already on file: check that it is the same person, then use renter_id ' || v_renter || '. If it is somebody else, hand it back.';
    end if;
  end if;
  return null;
end $$;

alter function app.api_call(text, text, jsonb, text) rename to api_call_pre7564;
create function app.api_call(p_hash text, p_tool text, p_args jsonb, p_client text default null) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  a jsonb := case when jsonb_typeof(p_args) = 'object' then p_args else '{}'::jsonb end;
  k api_keys;
  v_why text;
begin
  if p_tool in ('add_rental', 'record_past_trip') then
    select x.* into k from api_keys x join agent_roles r on r.user_id = x.user_id where x.key_hash = p_hash and x.revoked_at is null;
    if k.id is not null then
      v_why := coalesce(app.agent_guard(p_hash, p_tool, coalesce(a ->> 'confirm', '') = 'true'), app.agent_rental_problem(a));
      if v_why is not null then
        insert into api_calls (key_id, user_id, tool, args, ok, error, client) values (k.id, k.user_id, p_tool, a, false, left(v_why, 500), left(p_client, 64));
        return jsonb_build_object('ok', false, 'status', 403, 'error', v_why);
      end if;
    end if;
  end if;
  return app.api_call_pre7564(p_hash, p_tool, p_args, p_client);
end $$;

-- ================================================================ 4. WhatsApp: the Admin whose phone it is
select pg_temp.patch_fn(p.oid::regprocedure, $o$where r.user_id = u.id) order by u.created_at limit 1;$o$,
  $n$where r.user_id = u.id) order by (app.phone_e164(u.phone) = c.phone) desc nulls last, u.created_at limit 1;   -- 7564$n$)
  from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname = 'agent_wa_inbound';

revoke all on function app.agent_books(text), app.agent_role_from(text, boolean), app.agent_item_by_admin(uuid), app.agent_guard(text, text, boolean), app.agent_guard_pre7564(text, text, boolean),
  app.agent_rental_problem(jsonb), app.api_call(text, text, jsonb, text), app.api_call_pre7564(text, text, jsonb, text) from public, anon, authenticated;
grant execute on function app.agent_books(text), app.agent_role_from(text, boolean), app.agent_item_by_admin(uuid), app.agent_guard(text, text, boolean), app.agent_guard_pre7564(text, text, boolean),
  app.agent_rental_problem(jsonb), app.api_call(text, text, jsonb, text), app.api_call_pre7564(text, text, jsonb, text) to service_role;
