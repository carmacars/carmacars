-- 7897 (REQ-1487, Dec 29 2026): a renter who asked for an insurance replacement rental got a price and a pay link from an agent
-- while staff still had to call the insurer. The To do "Insurance replacement request" says "Send the renter no price"; nothing held
-- anyone to it. While that To do is open:
--   1. an agent's offer, pay link or message with a price is refused by the connector, which tells the agent what to write instead;
--   2. the site sends no automatic offer for that request.
-- Closing the To do (the insurer said yes or no) lets prices go again. An Admin's own key is not held.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then
    raise exception '7897: the text to change is not in % exactly once: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;

create function app.insurer_request_open(p_booking uuid) returns boolean
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select exists (select 1 from tasks t where t.booking_id = p_booking and t.task_type = 'insurer_replacement_request' and t.status in ('open', 'in_progress', 'waiting'))
$$;
revoke all on function app.insurer_request_open(uuid) from public, anon, authenticated;
grant execute on function app.insurer_request_open(uuid) to service_role;

-- the connector asks this before an agent's offer, pay link or message runs; null for an Admin's key and for everyone else's renter
create function public.server_agent_insurer_hold(p_hash text, p_tool text, p_args jsonb) returns text
language plpgsql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare
  v_words text := concat_ws(' ', p_args ->> 'subject', p_args ->> 'body', p_args ->> 'note');
  v_convo text; k text[]; b bookings; v_held text; v_phones text[]; v_to text;
  c_write constant text := 'Tell the renter that we are arranging the rental with their insurance company and will write as soon as the insurer answers; ask only for what the insurer needs (claim number, adjuster). A person calls the insurer and closes the To do: do not open another alert for it.';
begin
  if p_tool not in ('send_offer', 'create_offer', 'revise_offer', 'reopen_offer', 'airwallex_payment_link', 'reply_message', 'send_text', 'withdraw_offer', 'decline_request', 'complete_todo') then return null; end if;
  if p_tool in ('reply_message', 'send_text', 'withdraw_offer', 'decline_request')
     and v_words !~* '(\$\s?\d|\d\s?(\$|dollars|bucks|cad\M|/\s?day|(a|per) day|plus (tax|hst))|\mcad\s?\d|\m(total|price|rate) (is|of|comes to|would be) \d|carmacars\.ca/(pay|account/bookings/[^ ]*/(offer|pay))|first to pay)' then return null; end if;
  if not exists (select 1 from api_keys a join agent_roles ar on ar.user_id = a.user_id where a.key_hash = p_hash and a.revoked_at is null) then return null; end if;
  if p_tool = 'complete_todo' then   -- the hold is a person's to lift
    if exists (select 1 from tasks t where t.id::text = lower(btrim(p_args ->> 'id')) and t.task_type = 'insurer_replacement_request') then
      return 'REQ-1487: not done. Only a person who has the insurer''s answer closes this To do. Leave it open and finish as done.';
    end if;
    return null;
  end if;

  v_convo := lower(btrim(coalesce(p_args ->> 'booking', case when p_args ->> 'convo' ~* '^\s*CC-\d+\s*$' then p_args ->> 'convo' end)));
  select * into b from bookings where booking_number = upper(v_convo) or id::text = v_convo;
  select array_remove(array['t:' || app.phone_e164(coalesce(r.mobile, u.phone)), 't:' || app.phone_e164(u.phone)], null) into v_phones
    from renters r left join users u on u.id = r.user_id where r.id = b.renter_id;
  v_to := 't:' || app.phone_e164(coalesce(p_args ->> 'to', p_args #>> '{renter,mobile}'));
  if b.id is not null and app.insurer_request_open(b.id) then
    v_held := b.booking_number;
  elsif b.id is null or b.status not in ('confirmed', 'on_rent', 'returned', 'closed') or (v_to is not null and not v_to = any (coalesce(v_phones, '{}'))) then
    -- not about a rental of their own: any open insurance request of the same person holds it, on a second request too
    foreach v_convo in array array[p_args ->> 'convo', b.booking_number, 'r:' || (p_args ->> 'renter_id'),
        'r:' || (select c.renter_id from chat_conversations c where 'c:' || c.id = lower(btrim(p_args ->> 'convo')))] loop
      k := k || app.convo_person(coalesce(app.agent_convo_key(v_convo), lower(btrim(v_convo)), ''));
    end loop;
    k := k || array_remove(array[v_to, 'e:' || lower(btrim(p_args #>> '{renter,email}'))], null);
    select q.booking_number into v_held
      from tasks t join bookings q on q.id = t.booking_id join renters r on r.id = q.renter_id left join users u on u.id = r.user_id
     where t.task_type = 'insurer_replacement_request' and t.status in ('open', 'in_progress', 'waiting')
       and (q.renter_id = b.renter_id or array['e:' || lower(btrim(r.email)), 'e:' || lower(btrim(u.email)), 't:' || app.phone_e164(r.mobile), 't:' || app.phone_e164(u.phone)] && k)
     order by t.created_at desc limit 1;
  end if;
  if v_held is null then return null; end if;
  return format('REQ-1487: not sent. %s is an insurance replacement and the insurer has not answered yet, so the renter gets no price, offer or pay link. %s', v_held, c_write);
end $$;
revoke all on function public.server_agent_insurer_hold(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.server_agent_insurer_hold(text, text, jsonb) to service_role;

-- the site's own offers
select pg_temp.patch_fn('app.request_auto_offer(uuid)'::regprocedure,
  $q$  if app.booking_is_test(b.id) then return jsonb_build_object('offered', false, 'reason', 'Test booking'); end if;$q$,
  $q$  if app.booking_is_test(b.id) then return jsonb_build_object('offered', false, 'reason', 'Test booking'); end if;
  if app.insurer_request_open(b.id) then return jsonb_build_object('offered', false, 'reason', 'The insurer is asked first'); end if;   -- 7897$q$);
select pg_temp.patch_fn('app.request_to_instant(uuid)'::regprocedure,
  $q$  if app.booking_is_test(b.id) then return jsonb_build_object('instant', false, 'reason', 'Test booking'); end if;$q$,
  $q$  if app.booking_is_test(b.id) then return jsonb_build_object('instant', false, 'reason', 'Test booking'); end if;
  if app.insurer_request_open(b.id) then return jsonb_build_object('instant', false, 'reason', 'The insurer is asked first'); end if;   -- 7897$q$);
