-- 7041 (REQ-215, owner early Nov: "call transcripts and notes and messages and also the website signals generate an INTENT
-- for each renter and signals like budget and car classes and duration"). Done when: the lead shows intent, budget, class and
-- duration chips WITH THEIR SOURCES. 1506 read every call, text, email, chat, note and request into the signals, but kept
-- only how many texts it read (intent_scores.sources), so a chip could not say where it came from, and the site visits only
-- moved the score. Now:
--   1. app.intent_inputs also gives each text's kind (call, text, email, chat, social, lead, note, request), in the same order.
--   2. app.intent_compute keeps, per signal, where it came from and when (intent_scores.signal_from: {"budget": {"from":
--      "call", "at": ...}}): the newest text that said it wins, as before; a signal only the AI reading gave is "ai"; with
--      no car class said anywhere, the class of the cars the person looked at most on the site (last 30 days) is used, "site".
--   3. app.intent_json returns it as "from". The intent card shows each chip with its source (web features/intent).
-- SCHEMA_MARKER 7041. No applied migration is edited: the three functions are replaced with the same signatures (grants kept).

alter table intent_scores add column if not exists signal_from jsonb not null default '{}'::jsonb;
comment on column intent_scores.signal_from is 'Where each signal came from (7041): {"<signal>": {"from": call|text|email|chat|social|lead|note|request|ai|site, "at": time}}.';

create or replace function app.intent_inputs(p_kind text, p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  k jsonb := app.person_keys(case when p_kind = 'renter' then p_id end, case when p_kind = 'lead' then p_id end);
  v_renter uuid := (k ->> 'renter_id')::uuid;
  v_leads uuid[] := app.pk_uuids(k, 'leads');
  v_emails text[] := app.pk_texts(k, 'emails');
  v_keys text[] := array(select app.intent_phone_key(x) from unnest(app.pk_texts(k, 'phones')) x);
  v_texts text[];
  v_kinds text[];
  v_ats timestamptz[];
begin
  select coalesce(array_agg(x order by at desc nulls last), '{}'), coalesce(array_agg(src order by at desc nulls last), '{}'),
         coalesce(array_agg(at order by at desc nulls last), '{}')
    into v_texts, v_kinds, v_ats
    from (
    select x, src, at from (
      select concat_ws(' ', a.body, a.voicemail_text, a.ai_summary, a.quo_summary, a.next_steps::text, a.transcript::text) x,
             case when a.kind = 'call' then 'call' else 'text' end src, a.started_at at
        from app.person_phone(k, 60) a
      union all
      select coalesce(m.subject, '') || ' ' || coalesce(m.body, ''), case when m.channel = 'email' then 'email' else 'text' end, m.occurred_at from messages m
       where m.direction = 'inbound' and m.occurred_at > now() - interval '60 days' and (m.renter_id = v_renter or lower(m.from_address) = any (v_emails))
      union all
      select cm.body, 'chat', cm.at from chat_messages cm join chat_conversations c on c.id = cm.conversation_id
       where (c.renter_id = v_renter or c.lead_id = any (v_leads)) and cm.sender = 'visitor' and cm.at > now() - interval '60 days'
      union all
      select q.question, 'social', q.created_at from auto_replies q
       where q.channel in ('whatsapp', 'messenger', 'instagram') and q.question is not null and q.created_at > now() - interval '60 days'
         and (app.intent_phone_key(q.sender) = any (v_keys) or lower(q.sender) = any (v_emails))
      union all
      select concat_ws(' ', l.message, l.pipeline_note, l.vehicle_text, l.payload::text), 'lead', l.created_at from leads l where l.id = any (v_leads)
      union all
      select lc.note, 'note', lc.at from lead_contacts lc where lc.lead_id = any (v_leads) and nullif(btrim(lc.note), '') is not null and lc.at > now() - interval '60 days'
      union all
      select r.staff_note, 'note', coalesce(r.updated_at, r.created_at) from renters r where r.id = v_renter and nullif(btrim(r.staff_note), '') is not null
      union all
      select n.body, 'note', n.created_at from renter_notes n where n.renter_id = v_renter and n.removed_at is null and n.created_at > now() - interval '60 days'
      union all
      select concat_ws(' ', b.request_note, b.notes), 'request', b.created_at from bookings b
       where b.renter_id = v_renter and not coalesce(b.is_placeholder, false) and b.created_at > now() - interval '60 days'
         and coalesce(nullif(btrim(b.request_note), ''), nullif(btrim(b.notes), '')) is not null
    ) q where nullif(btrim(x), '') is not null order by at desc nulls last limit 80) z;
  return jsonb_build_object('texts', to_jsonb(v_texts), 'kinds', to_jsonb(v_kinds), 'ats', to_jsonb(v_ats), 'behaviour', app.person_behaviour(k),
    -- the class of the cars viewed most on the site (30 days), for when no text names one
    'site_class', (select case v.class::text when 'suv' then 'suv' when 'economy' then 'economy' when 'luxury' then 'luxury' when 'premium' then 'luxury'
                                          when 'exotic' then 'sports' end
                     from app.person_sessions(k, 30) s, unnest(s.cars_viewed) c join vehicles v on v.id = c
                    where v.class::text in ('suv', 'economy', 'luxury', 'premium', 'exotic')
                    group by 1 order by count(*) desc, 1 limit 1));
end $$;

create or replace function app.intent_compute(p_kind text, p_id uuid) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  i jsonb := app.intent_inputs(p_kind, p_id);
  v_sig jsonb := '{}'::jsonb;
  v_from jsonb := '{}'::jsonb;
  x jsonb;
  e jsonb;
  key text;
  n integer;
  sc jsonb;
  v_ai jsonb := (select s.ai from intent_scores s where s.subject_kind = p_kind and s.subject_id = p_id);
  v_ai_at timestamptz := (select s.ai_at from intent_scores s where s.subject_kind = p_kind and s.subject_id = p_id);
  st program_settings := app.settings();
  v_label text;
  v_n integer := jsonb_array_length(i -> 'texts');
begin
  -- the newest text first: its value of a signal wins, and it is that signal's source
  for x, n in select t, o from jsonb_array_elements(i -> 'texts') with ordinality a(t, o) loop
    e := app.intent_extract(x #>> '{}');
    for key in select jsonb_object_keys(e) loop
      if not v_sig ? key then
        v_from := v_from || jsonb_build_object(key, jsonb_build_object('from', coalesce(i -> 'kinds' ->> (n - 1)::int, 'text'), 'at', i -> 'ats' -> (n - 1)::int));
      end if;
    end loop;
    v_sig := e || v_sig;
  end loop;
  if v_ai is not null then
    for key in select k from jsonb_each(v_ai) a(k, val) where k in ('budget', 'car_class', 'duration_days', 'dates', 'urgency', 'delivery', 'coverage') and not v_sig ? k loop
      v_from := v_from || jsonb_build_object(key, jsonb_build_object('from', 'ai', 'at', v_ai_at));
    end loop;
    v_sig := (select coalesce(jsonb_object_agg(k, val), '{}'::jsonb) from jsonb_each(v_ai) e(k, val) where k in ('budget', 'car_class', 'duration_days', 'dates', 'urgency', 'delivery', 'coverage')) || v_sig;
  end if;
  if not v_sig ? 'car_class' and i ->> 'site_class' is not null then
    v_sig := v_sig || jsonb_build_object('car_class', i ->> 'site_class');
    v_from := v_from || jsonb_build_object('car_class', jsonb_build_object('from', 'site', 'at', null));
  end if;
  sc := app.intent_score(v_sig, i -> 'behaviour');
  v_label := case when v_n = 0 and (sc ->> 'score')::int = 0 then 'unknown' when (sc ->> 'score')::int >= st.intent_hot_score then 'hot'
                  when (sc ->> 'score')::int >= st.intent_warm_score then 'warm' else 'cold' end;
  insert into intent_scores (subject_kind, subject_id, score, label, signals, signal_from, reasons, sources, text_sha, computed_at)
  values (p_kind, p_id, (sc ->> 'score')::int, v_label, v_sig, v_from, sc -> 'reasons', v_n, md5((i -> 'texts')::text), now())
  on conflict (subject_kind, subject_id) do update set score = excluded.score, label = excluded.label, signals = excluded.signals, signal_from = excluded.signal_from,
    reasons = excluded.reasons, sources = excluded.sources, text_sha = excluded.text_sha, computed_at = now();
  return app.intent_json(p_kind, p_id);
end $$;

create or replace function app.intent_json(p_kind text, p_id uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object('kind', s.subject_kind, 'id', s.subject_id, 'score', s.score, 'label', s.label, 'signals', s.signals, 'from', s.signal_from,
    'reasons', s.reasons, 'sources', s.sources, 'computed_at', s.computed_at, 'ai_at', s.ai_at)
    from intent_scores s where s.subject_kind = p_kind and s.subject_id = p_id
$$;
