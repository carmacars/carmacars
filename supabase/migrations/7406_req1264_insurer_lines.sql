-- 7406 (REQ-1264, REQ-1265): every insurance company has a claims line, and a line several people share is the company's.
-- Found on the live site after 7362 (Dec 22): no company had its own claims phone saved, so only adjusters were contacts; three TD
-- adjusters share one line with an extension each, so every call from it showed one of them; "877 855 3767 +720043" was no number.
--   1. An extension after "+" or "," is dropped too.
--   2. A number of one person is that person (the company they last handled a rental for); a number of several people, or a
--      company's own line, is the company ("TD General / Primmum" when two companies share it), and the call lists the claims of both.
--   3. The claims line each company publishes is saved where the company has none. A number staff typed is never replaced.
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

-- ================================================================ 1. the number without its extension
create or replace function app.insurer_phone_e164(p text) returns text
language sql immutable as $$ select app.phone_e164(regexp_replace(coalesce(p, ''), '(?<=[0-9])\s*(x|ext\.?|extension|#|,|\+)\s*[0-9]{1,6}\s*$', '', 'i')) $$;

-- ================================================================ 2. whose line it is
create view app.insurer_lines_v as
  select app.insurer_phone_e164(a.phone) as n, i.id as insurer_id, i.name as insurer, a.id as adjuster_id, coalesce(a.name, a.email::text) as person, a.updated_at as at,
         (select max(b.pickup_at) from bookings b where b.insurer_adjuster_id = a.id) as last_rental
    from insurer_adjusters a join insurers i on i.id = a.insurer_id where a.is_active and i.is_active and a.phone is not null
  union all
  select app.insurer_phone_e164(p.phone), i.id, i.name, null, null, i.updated_at, (select max(b.pickup_at) from bookings b where b.insurer_id = i.id)
    from insurers i cross join lateral (values (i.claims_phone), (i.billing_phone)) p(phone) where i.is_active and p.phone is not null;
comment on view app.insurer_lines_v is '7406 (REQ-1264): every phone of an insurance company or its adjusters, without the extension; person is null for a company''s own line.';
revoke all on app.insurer_lines_v from public, anon, authenticated;

create or replace function app.insurer_for_number(p_number text) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  with l as (select * from app.insurer_lines_v v where v.n = app.phone_e164(p_number)),
       s as (select count(distinct lower(btrim(person))) = 1 as one_person, string_agg(distinct insurer, ' / ') as companies from l)
  select case when s.one_person
           then jsonb_build_object('insurer_id', l.insurer_id, 'adjuster_id', l.adjuster_id, 'insurer', l.insurer, 'adjuster', l.person, 'label', l.person || ' (' || l.insurer || ')')
           else jsonb_build_object('insurer_id', l.insurer_id, 'adjuster_id', null, 'insurer', l.insurer, 'adjuster', null, 'label', s.companies) end
    from l, s where l.person is not null or not s.one_person
   order by l.last_rental desc nulls last, l.at desc limit 1
$$;

-- the call card of a line two companies share lists the claims of both, each with its company
alter function app.insurer_call_card(uuid, uuid, uuid) rename to insurer_call_card_pre7406;
create function app.insurer_call_card(p_by uuid, p_insurer uuid, p_adjuster uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  r jsonb := app.insurer_call_card_pre7406(p_by, p_insurer, p_adjuster);
begin
  if r is null or p_adjuster is not null then return r; end if;
  return jsonb_set(r, '{claims}', (r -> 'claims') || coalesce((
    select jsonb_agg(c || jsonb_build_object('adjuster', concat_ws(', ', c ->> 'adjuster', o.insurer)) order by o.insurer, c ->> 'pickup_at' desc)
      from (select distinct x.insurer_id, x.insurer from app.insurer_lines_v x join app.insurer_lines_v mine on mine.n = x.n
             where mine.insurer_id = p_insurer and x.insurer_id <> p_insurer) o,
           jsonb_array_elements(app.insurer_active_claims(p_by, o.insurer_id, null, 30)) c), '[]'::jsonb));
end $$;
select pg_temp.copy_grants('app.insurer_call_card(uuid, uuid, uuid)'::regprocedure, 'app.insurer_call_card_pre7406(uuid, uuid, uuid)'::regprocedure);
revoke all on function app.insurer_call_card_pre7406(uuid, uuid, uuid) from public, anon, authenticated;

-- Quo names the line the same way
alter view app.quo_people_v rename to quo_people_pre7406_v;
create view app.quo_people_v as
  select q.n, q.rank, q.kind, q.ref_id, case when q.kind in ('insurer', 'insurer_adjuster') then coalesce(app.insurer_for_number(q.n) ->> 'label', q.name) else q.name end as name,
         q.email, q.company, q.role, q.at
    from app.quo_people_pre7406_v q;
comment on view app.quo_people_v is 'Quo contacts (0190, 7362, 7406): every person on the site with a phone number, as Quo should know them; an insurer''s line is named as app.insurer_for_number names it; rank 1 (staff) is the strongest.';
do $$ declare g text; begin
  revoke all on app.quo_people_v from public, anon, authenticated;
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_table_privilege(g, 'app.quo_people_pre7406_v', 'select') then execute format('grant select on app.quo_people_v to %I', g); end if;
  end loop;
end $$;

-- ================================================================ 3. the claims line each company publishes (read on its own site, Dec 22 2026)
update insurers i set claims_phone = d.phone
  from (values ('^allstate', '1-800-387-0462'), ('^belair', '1-877-228-2656'), ('^caa\M', '1-877-222-1717'), ('^certas', '1-888-776-8343'),
               ('^(definity|economical)', '1-800-607-2424'), ('^echelon', '1-866-252-2854'), ('^gore mutual', '1-844-974-4673'),
               ('^(primmum|td (general|home|insurance))', '1-866-454-8910'), ('^zurich', '1-866-345-3454')) d(pattern, phone)
 where i.name ~* d.pattern and nullif(btrim(i.claims_phone), '') is null;

-- threads and Quo contacts follow the new rule
update phone_threads t set insurer_id = (x.j ->> 'insurer_id')::uuid, adjuster_id = (x.j ->> 'adjuster_id')::uuid,
       name = case when t.match_kind = 'unknown' then x.j ->> 'label' else t.name end
  from (select pt.id, app.insurer_for_number(pt.number) as j from phone_threads pt where pt.number in (select n from app.insurer_lines_v)) x
 where x.id = t.id and x.j is not null;
select app.quo_contact_mark(n) from (select distinct n from app.insurer_lines_v where n is not null) x;
