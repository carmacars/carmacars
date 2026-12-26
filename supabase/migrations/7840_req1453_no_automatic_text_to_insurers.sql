-- 7840 (REQ-1453, owner's standing rule that only a person writes to an insurer; asked Dec 26 2026): 7521 stopped the site's own texts to
-- an insurance company's number, but a role agent's text carries the agent's user id, so it passed as a person's. An agent was also given
-- such a number's conversation and its missed call to answer. Now neither happens: a person still gets the "Missed call" To do and the
-- "waiting for an answer" notice, as before. The numbers are those on file for the companies and the adjusters (app.insurer_lines_v), and an adjuster's number
-- typed on an insurance rental but never saved to the company.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then
    raise exception '7840: the text to change is not in % exactly once: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;

-- the number of an insurance company or an adjuster: on file, or typed on an insurance rental (never one that is a renter's, an owner's or a sign-in's)
create function app.insurer_number(p_number text) returns boolean
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select app.insurer_for_number(p_number) is not null
      or (exists (select 1 from bookings b where b.insurer_adjuster_phone is not null and app.insurer_phone_e164(b.insurer_adjuster_phone) = app.phone_e164(p_number))
          and not exists (select 1 from renters r where app.phone_e164(r.mobile) = app.phone_e164(p_number))
          and not exists (select 1 from owners o where app.phone_e164(o.phone) = app.phone_e164(p_number))
          and not exists (select 1 from users u where app.phone_e164(u.phone) = app.phone_e164(p_number)))
$$;
revoke all on function app.insurer_number(text) from public, anon, authenticated;
grant execute on function app.insurer_number(text) to service_role;

-- a conversation with an insurance company's number: an unknown number's, or a lead's that gave it
create function app.convo_insurer(p_convo text) returns boolean
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  -- app.convo_person raises on null, and a To do may have no conversation
  select case when p_convo is null then false
         else exists (select 1 from unnest(app.convo_person(p_convo)) k(v) where k.v like 't:%' and app.insurer_number(substr(k.v, 3))) end
$$;
revoke all on function app.convo_insurer(text) from public, anon, authenticated;
grant execute on function app.convo_insurer(text) to service_role;

-- the "we got your message" reply and the automatic answers, by text or WhatsApp
select pg_temp.patch_fn('app.insurer_sender(text,text)'::regprocedure,
  $q$select case p_channel when 'sms' then app.insurer_for_number(p_sender) is not null
                        when 'email' then$q$,
  $q$select case when p_channel in ('sms', 'whatsapp') then app.insurer_number(p_sender)
                        when p_channel = 'email' then$q$);

-- every other automatic text; a text "from" a role agent is automatic too
select pg_temp.patch_fn('app.phone_outbox_put(text,text,text,uuid,uuid,text,uuid,text,timestamptz,text,uuid)'::regprocedure,
  $q$  if p_by is null and (app.insurer_for_number(p_number) is not null or app.person_only(null, p_number)) then return null; end if;$q$,
  $q$  if p_by is null and (app.insurer_number(p_number) or app.person_only(null, p_number)) then return null; end if;
  if p_by is not null and exists (select 1 from agent_roles r where r.user_id = p_by) and app.insurer_number(p_number) then return null; end if;   -- 7840$q$);

-- a missed call or a voicemail: a person's To do, no text back
select pg_temp.patch_fn('app.server_missed_call_due(integer)'::regprocedure,
  $q$when t.insurer_id is not null or app.insurer_for_number(t.number) is not null then$q$,
  $q$when t.insurer_id is not null or app.insurer_number(t.number) then$q$);

-- the connector refuses the agent before it writes, and says why
select pg_temp.patch_fn('public.server_agent_person_only(text,jsonb)'::regprocedure,
  $q$    k := k || app.convo_person($q$,
  $q$    if app.convo_insurer(coalesce(app.agent_convo_key(v_convo), lower(btrim(v_convo)), '')) then v_insurer := true; end if;   -- 7840
    k := k || app.convo_person($q$);
select pg_temp.patch_fn('public.server_agent_person_only(text,jsonb)'::regprocedure,
  $q$v_convo text; k text[];$q$, $q$v_convo text; k text[]; v_insurer boolean := app.insurer_number(p_args ->> 'to');$q$);
select pg_temp.patch_fn('public.server_agent_person_only(text,jsonb)'::regprocedure,
  $q$  end loop;$q$,
  $q$  end loop;
  if v_insurer then
    return 'REQ-1453: not sent. This is an insurance company''s number. Only a person contacts an insurer: write nothing and hand this back to a person.';
  end if;$q$);

-- the sweep gives an agent neither the conversation nor the missed call; nor does the retry after a pause, nor "the help is in"
select pg_temp.patch_fn('app.convo_person_only(text)'::regprocedure,
  $q$app.person_only(substr(k.v, 3), substr(k.v, 3)))$q$, $q$app.person_only(substr(k.v, 3), substr(k.v, 3))) or app.convo_insurer(p_convo)$q$);
select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure,
  $q$continue when exists (select 1 from unnest(app.convo_person(x.convo)) k(v) where app.person_only(substr(k.v, 3), substr(k.v, 3)));$q$,
  $q$continue when app.convo_person_only(x.convo);$q$);
select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure,
  $q$       and t.queue <> 'admin'$q$,
  $q$       and not (t.related_table = 'phone_threads' and app.convo_insurer('p:' || t.related_id))   -- 7840
       and t.queue <> 'admin'$q$);
