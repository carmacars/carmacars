-- REQ-1295 (the owner, Dec 24 2026: "Data health is bad"): three false alarms fixed at the root.
-- 1. Leads not followed up also counted leads already marked handled, or already answered by a call or a person's text.
-- 2. Sample car requests counted every repeat request: now one line per person.
-- 3. Model family not recognized: BMW "M440", "3"/"Series", "X5M", "X4M40" and Mercedes "GTS", "Maybach"/"Sedan" are read now
--    (the same cases as web/src/features/vin/model-family.cases.json), and the cars on file are renamed.
-- No applied migration is edited: app.data_health and app.car_model_family are wrapped.
-- SCHEMA_MARKER 7441.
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

-- ================================================================ 1 and 2. the data health checks
-- true when a person already dealt with the lead: handled, a logged call/text/email, an answered call, or a text a person sent
create function app.lead_was_answered(l leads) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select l.handled_at is not null
    or exists (select 1 from lead_contacts c where c.lead_id = l.id and c.channel <> 'note')
    or exists (select 1 from phone_activity a join phone_threads t on t.id = a.thread_id
                where (a.lead_id = l.id or t.number = app.phone_e164(l.phone)) and a.started_at > l.created_at
                  and ((a.kind = 'call' and a.answered_at is not null)
                       or (a.kind = 'text' and a.direction = 'out' and (a.sent_by is not null or a.outbox_id is null)
                           -- not the automatic text back after a missed call
                           and not exists (select 1 from phone_activity m where m.thread_id = a.thread_id and m.kind = 'call' and m.missed
                                              and m.started_at between a.started_at - interval '2 minutes' and a.started_at))))
$$;
revoke all on function app.lead_was_answered(leads) from public, anon, authenticated;
grant execute on function app.lead_was_answered(leads) to service_role;

alter function app.data_health(timestamptz) rename to data_health_pre7441;
create function app.data_health(p_now timestamptz default now()) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  r jsonb := app.data_health_pre7441(p_now);
  c jsonb;
  s jsonb;
  x jsonb;
  checks jsonb := '[]'::jsonb;
  n integer := (r ->> 'issues')::integer;
begin
  for c in select e from jsonb_array_elements(r -> 'checks') with ordinality t(e, o) order by o loop
    s := c;
    if c ->> 'key' = 'lead_followup' then
      select coalesce(jsonb_agg(i order by o), '[]'::jsonb) into x
        from jsonb_array_elements(c -> 'items') with ordinality t(i, o)
       where not exists (select 1 from leads l where l.id = (i ->> 'id')::uuid and l.kind not in ('owner_program', 'owner_recruit')
                            and app.lead_was_answered(l));
      s := app.dh_check(c ->> 'key', 'Leads not followed up', 'Real leads nobody has answered', x, '/admin/leads');
    elsif c ->> 'key' = 'sample_requests' then
      -- one line per person (their first request), and how many times they asked
      select coalesce(jsonb_agg(case when q.times > 1 then jsonb_set(q.i, '{text}', to_jsonb((q.i ->> 'text') || ' (asked ' || q.times || ' times)')) else q.i end
                                order by q.i ->> 'text'), '[]'::jsonb) into x
        from (select distinct on (k.who) k.i, count(*) over (partition by k.who) times
                from (select i, o, coalesce(nullif(right(regexp_replace(coalesce(l.phone, ''), '\D', '', 'g'), 10), ''), lower(l.email), i ->> 'id') who
                        from jsonb_array_elements(c -> 'items') with ordinality t(i, o)
                        left join leads l on l.id = (i ->> 'id')::uuid) k
               order by k.who, k.o) q;
      s := app.dh_check(c ->> 'key', 'Sample car requests', 'Real people who asked for a sample car and were not offered a real one', x, '/admin/leads');
    end if;
    n := n - (c ->> 'count')::integer + (s ->> 'count')::integer;
    checks := checks || jsonb_build_array(s);
  end loop;
  return jsonb_set(jsonb_set(r, '{checks}', checks), '{issues}', to_jsonb(n));
end $$;
select pg_temp.copy_grants('app.data_health(timestamptz)'::regprocedure, 'app.data_health_pre7441(timestamptz)'::regprocedure);
revoke all on function app.data_health_pre7441(timestamptz) from public, anon, authenticated;
grant execute on function app.data_health_pre7441(timestamptz) to service_role;

-- ================================================================ 3. the model names
alter function app.car_model_family(text, text, text) rename to car_model_family_pre7441;
create function app.car_model_family(p_make text, p_model text, p_trim text) returns jsonb
language plpgsql immutable set search_path = public, app, pg_temp as $$
declare
  mo text := btrim(regexp_replace(coalesce(p_model, ''), '\s+', ' ', 'g'));
  tr text := nullif(btrim(regexp_replace(coalesce(p_trim, ''), '\s+', ' ', 'g')), '');
  mk text := upper(btrim(coalesce(p_make, '')));
  s text[];
begin
  if mk in ('MERCEDES-BENZ', 'MERCEDES BENZ', 'MERCEDES', 'MERCEDES-AMG', 'MERCEDES-MAYBACH', 'MERCE', 'MB') then
    if upper(mo) = 'GTS' then return jsonb_build_object('model', 'AMG GT', 'trim', app.mf_join(array['GT S', tr]), 'known', true); end if;
    if upper(mo) = 'MAYBACH' and tr ~* '^sedan\y' then
      return jsonb_build_object('model', 'S-Class', 'trim', app.mf_join(array['Maybach', tr]), 'known', true);
    end if;
  elsif mk = 'BMW' then
    s := regexp_match(mo, '^[Mm]([1-8])(\d{2})$');
    if s is not null then return jsonb_build_object('model', s[1] || ' Series', 'trim', app.mf_join(array['M' || s[1] || s[2], tr]), 'known', true); end if;
    if mo ~ '^[1-8]$' and tr ~* '^series\y' then
      return jsonb_build_object('model', mo || ' Series', 'trim', nullif(btrim(regexp_replace(tr, '^series', '', 'i')), ''), 'known', true);
    end if;
    s := regexp_match(mo, '^[Xx]([3-6]) ?[Mm]$');
    if s is not null then return jsonb_build_object('model', 'X' || s[1] || ' M', 'trim', tr, 'known', true); end if;
    s := regexp_match(mo, '^[Xx]([1-7])([Mm]\d{2}[IiDd]?)$');
    if s is not null then return jsonb_build_object('model', 'X' || s[1], 'trim', app.mf_join(array[upper(left(s[2], 1)) || lower(substr(s[2], 2)), tr]), 'known', true); end if;
  end if;
  return app.car_model_family_pre7441(p_make, p_model, p_trim);
end $$;
select pg_temp.copy_grants('app.car_model_family(text, text, text)'::regprocedure, 'app.car_model_family_pre7441(text, text, text)'::regprocedure);
comment on function app.car_model_family(text, text, text) is 'One model per car family (0520, 7441): {model, trim, known}. The same rule as web/src/features/vin/model-family.ts.';

select app.car_model_family_backfill();
