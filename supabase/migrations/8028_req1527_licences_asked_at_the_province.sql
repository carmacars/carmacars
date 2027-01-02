-- 8028 (REQ-1527, the owner, Jan 1 2027): every driver's licence is checked with its province before the car goes out. 7948 keeps the answer
-- and acts on it. This file asks: which licences are due now, one claim for each, and its answer. The service is Verifik (the owner's choice, Jan 1,
-- 11:14 pm), asked by /api/jobs/licence-province once its key is set (VERIFIK_TOKEN). The owner, Jan 2, 12:15 am: every licence, also from elsewhere. So each goes to the
-- check for the place that issued it; Verifik documents Ontario and Florida (and Kansas, which wants a name and a birth date: not asked). A licence from
-- any other place says "Not checked with the province" and goes through the normal review; it holds nothing.
-- Verifik documents one answer, "Valid". Until its refusals were compared with Ontario's own page they hold nothing: a person gets a To do to look.
-- Each check costs money, so a licence is asked about once for a rental and never for a test booking:
--   due: a confirmed booking, or an accepted one still to be paid (staff can hand that car over too), not handed over,
--   pickup in the next 48 hours (or up to 3 hours ago), a licence of a province the service covers, with a number;
--   not again within 7 days of an answer (an unclear one is paid too; 6 hours when there was none), except a licence not found valid that the renter sent again after that answer (it may be put right);
--   at most 5 answers a driver in 24 hours, and only 3 minutes after the last photo came or was read (front and
--   back come one after the other). A photo that is still being read waits for its read; one the reader never read counts as sent again.
-- Not here: a driver added after the car went out. 7948 acts only before the handover.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then
    raise exception '8028: the text to change is not in % exactly once: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;

-- the privacy policy names who gets the number, as 7776 did for the AI service. Runs once; a policy without the line before it is left alone
update site_content_blocks
   set body = replace(body, '- **Service providers.** Hosting,', $t$- **Licence check.** Verifik, a company in the United States. We can send it the number of a driver's licence, and nothing else, to ask whether the licence is valid.
- **Service providers.** Hosting,$t$), updated_at = now()
 where block_key = 'legal.privacy' and body like '%- **Service providers.** Hosting,%' and body not like '%- **Licence check.**%';
update site_content_blocks set data = data || jsonb_build_object('last_updated', to_char(app.today(), 'FMMonth FMDD, YYYY')), updated_at = now()
 where block_key = 'legal.meta' and exists (select 1 from site_content_blocks where block_key = 'legal.privacy' and body like '%- **Licence check.**%');

-- every ask is a row, also one with no answer or one we do not act on; only a row that counts says something about the licence
alter table public.licence_province_checks add column counts boolean not null default true;
alter table public.licence_province_checks drop constraint licence_province_checks_result_check;
alter table public.licence_province_checks add constraint licence_province_checks_result_check check (result in ('valid', 'not_valid', 'interlock', 'not_found', 'unclear', 'failed')
  and (not counts or result not in ('unclear', 'failed')));
comment on column public.licence_province_checks.counts is '8028 (REQ-1527): false for an ask with no clear answer, and for a refusal by a service whose refusals are still being compared with the province''s own page.';
select pg_temp.patch_fn('app.licence_province_last(uuid, uuid)', $o$where c.driver_id = p_driver and$o$, $n$where c.driver_id = p_driver and c.counts and$n$);
-- a service whose refusals may hold a car. Verifik: a migration adds it once its refusals were seen to agree with Ontario's page
create function app.licence_province_trusted(p_source text) returns boolean language sql immutable as $$ select p_source is distinct from 'Verifik' $$;

create function app.licence_issuer_province(p_issuer text) returns text
language sql immutable as $$
  select case regexp_replace(upper(translate(coalesce(p_issuer, ''), 'Éé', 'EE')), '[^A-Z]', '', 'g')
    when 'ON' then 'ON' when 'ONT' then 'ON' when 'ONTARIO' then 'ON'
    when 'QC' then 'QC' when 'PQ' then 'QC' when 'QUEBEC' then 'QC'
    when 'BC' then 'BC' when 'BRITISHCOLUMBIA' then 'BC'
    when 'AB' then 'AB' when 'ALBERTA' then 'AB'
    when 'SK' then 'SK' when 'SASKATCHEWAN' then 'SK'
    when 'MB' then 'MB' when 'MANITOBA' then 'MB'
    when 'NB' then 'NB' when 'NEWBRUNSWICK' then 'NB'
    when 'NS' then 'NS' when 'NOVASCOTIA' then 'NS'
    when 'PE' then 'PE' when 'PEI' then 'PE' when 'PRINCEEDWARDISLAND' then 'PE'
    when 'NL' then 'NL' when 'NEWFOUNDLAND' then 'NL' when 'NEWFOUNDLANDANDLABRADOR' then 'NL'
    when 'YT' then 'YT' when 'YUKON' then 'YT'
    when 'NT' then 'NT' when 'NORTHWESTTERRITORIES' then 'NT'
    when 'NU' then 'NU' when 'NUNAVUT' then 'NU' end
$$;

-- where the licence in use was issued: a province (ON), a state (US-FL; US for the others), 'other' for another country, null when it was not read.
-- The place printed with this number, else the one on the driver's record when the record has this number
create function app.licence_place(p_driver uuid, p_num text) returns text
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select case when x.land = 'US' or x.land is null and upper(btrim(x.issuer)) in ('FL', 'FLORIDA') then case when upper(btrim(x.issuer)) in ('FL', 'FLORIDA') then 'US-FL' else 'US' end
              when coalesce(x.land, 'CA') = 'CA' then coalesce(app.licence_issuer_province(x.issuer), 'other') else 'other' end
    from (select r.issuer, case when nullif(btrim(r.country), '') is null then null when upper(btrim(r.country)) in ('CA', 'CAN', 'CANADA') then 'CA'
                                when regexp_replace(upper(r.country), '[^A-Z]', '', 'g') in ('US', 'USA', 'UNITEDSTATES', 'UNITEDSTATESOFAMERICA') then 'US' else 'OTHER' end as land
            from (select z.* from (select l.issuer, l.country, 1 as n, (l.source = 'barcode') as bar, l.created_at from licence_reads l
                                    where l.driver_id = p_driver and l.issuer is not null and regexp_replace(upper(l.licence_number), '[^A-Z0-9]', '', 'g') = p_num
                                  union all
                                  select d.licence_issuer, null, 2, false, null from drivers d
                                    where d.id = p_driver and d.licence_issuer is not null and regexp_replace(upper(d.licence_number), '[^A-Z0-9]', '', 'g') = p_num) z
                   order by z.n, z.bar desc, z.created_at desc limit 1) r) x
$$;
-- the places a connected service can check. A new one is added here and in web/src/integrations
create function app.licence_places_checked() returns text[] language sql immutable as $$ select array['ON', 'US-FL'] $$;

create function app.licence_province_due(p_limit integer default 20, p_now timestamptz default now(), p_provinces text[] default app.licence_places_checked())
returns table (booking_id uuid, driver_id uuid, licence_number text, province text, pickup_at timestamptz)
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select q.booking_id, q.driver_id, q.licence_number, q.province, q.pickup_at from (
    select distinct on (d.driver_id, k.num) b.id as booking_id, d.driver_id, k.num as licence_number, i.province, b.pickup_at
      from bookings b
      join booking_drivers d on d.booking_id = b.id and d.driver_id is not null
      cross join lateral (select app.licence_number_in_use(b.id, d.driver_id) as num offset 0) k
      cross join lateral (select app.licence_place(d.driver_id, k.num) as province offset 0) i
      left join lateral (select c.result, c.checked_at from licence_province_checks c where c.driver_id = d.driver_id and c.licence_number = k.num
                          order by c.checked_at desc limit 1) a on true
      left join lateral (select greatest((select max(l.created_at) from licence_reads l where l.driver_id = d.driver_id),
          (select max(u.uploaded_at) from verification_uploads u where u.driver_id = d.driver_id and u.kind in ('licence_front', 'licence_back'))) as at,
        exists (select 1 from verification_uploads u where u.driver_id = d.driver_id and u.booking_id = b.id and u.kind in ('licence_front', 'licence_back') and app.licence_read_open(u.id)) as reading) n on true
     where (b.status = 'confirmed' or b.status = 'pending_payment' and b.offer_approved_version = b.current_offer_version) and b.handed_over_at is null and not coalesce(b.is_placeholder, false) and not app.booking_is_test(b.id)
       and b.pickup_at between p_now - interval '3 hours' and p_now + interval '48 hours'
       and k.num is not null and i.province = any (p_provinces)
       and not n.reading and (n.at is null or n.at < p_now - interval '3 minutes')
       and (a.checked_at is null or a.checked_at < p_now - interval '7 days' or (a.result <> 'valid' and n.at > a.checked_at)
            or (a.result = 'failed' and a.checked_at < p_now - interval '6 hours'))
       and (select count(*) from licence_province_checks c where c.driver_id = d.driver_id and c.checked_at > p_now - interval '24 hours') < 5
     order by d.driver_id, k.num, b.pickup_at) q
   order by q.pickup_at, q.driver_id
   limit least(greatest(coalesce(p_limit, 20), 1), 100)
$$;

-- one To do a driver while the newest answer about the number in use is one that holds nothing (an untrusted refusal, or words we do not know),
-- for the first pickup within 48 hours. It closes by itself when that is settled, and moves to the driver's next booking when the first one ends.
-- Closed by a person: not raised again for the same answer. Run by every claim and answer
create function app.licence_province_confirm_sweep() returns integer
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare
  r record;
  n integer := 0;
begin
  create temp table if not exists licence_confirm_open (booking_id uuid, driver_id uuid, result text, words text, source text, checked_at timestamptz, office text) on commit drop;
  truncate licence_confirm_open;
  insert into licence_confirm_open
    select b.id, d.driver_id, c.result, c.reference, c.source, c.checked_at, case app.licence_place(d.driver_id, c.licence_number) when 'US-FL' then 'Florida' else 'Ontario' end
      from (select distinct x.driver_id from licence_province_checks x where not x.counts and x.result <> 'failed') x
      join booking_drivers d on d.driver_id = x.driver_id
      join bookings b on b.id = d.booking_id and b.status::text in ('pending_payment', 'confirmed') and b.handed_over_at is null and not coalesce(b.is_placeholder, false)
      cross join lateral (select * from licence_province_checks k where k.driver_id = d.driver_id and k.result <> 'failed'
                            and k.licence_number = app.licence_number_in_use(b.id, d.driver_id) order by k.checked_at desc, k.id limit 1) c
     where not c.counts;
  update tasks t set status = 'done', completed_at = now(), completion_note = 'Settled: the licence is valid or changed, the driver is off the booking, or the booking ended'
   where t.task_type = 'licence_province_confirm' and t.status in ('open', 'in_progress', 'waiting')
     and not exists (select 1 from licence_confirm_open o where t.dedupe_key = 'licence_province_confirm:' || o.booking_id || ':' || o.driver_id);
  for r in select distinct on (o.driver_id) o.*, b.booking_number, b.pickup_at, b.vehicle_id, b.renter_id, d.full_name
             from licence_confirm_open o join bookings b on b.id = o.booking_id join booking_drivers d on d.booking_id = b.id and d.driver_id = o.driver_id
            where b.pickup_at between now() - interval '3 hours' and now() + interval '48 hours'
              and not exists (select 1 from tasks t where t.task_type = 'licence_province_confirm' and t.dedupe_key like '%:' || o.driver_id
                                and (t.status in ('open', 'in_progress', 'waiting') or t.created_at >= o.checked_at and coalesce(t.completion_note, '') not like 'Settled: the licence is valid or changed,%'))
            order by o.driver_id, b.pickup_at loop
    perform app.raise_task(p_type => 'licence_province_confirm', p_title => format('%s: look this licence up on %s''s page', r.booking_number, r.office),
      p_detail => format('%s answered: %s. Driver: %s. Pickup %s. We are still comparing %s with %s, so this holds nothing yet. A person looks up the number of the licence on %s''s free page for the status of a driver''s licence. Not valid there too: this driver does not take the car, and an Admin is told. Valid there: write that here, and the booking goes on. Say nothing to the renter before that.',
        r.source, case r.result when 'not_valid' then 'not valid' when 'interlock' then 'only with an ignition interlock' when 'not_found' then 'no such licence' else 'something we do not know: ' || coalesce(r.words, 'nothing') end,
        coalesce(r.full_name, 'the driver'), app.fmt_at(r.pickup_at), r.source, r.office, r.office),
      p_booking => r.booking_id, p_vehicle => r.vehicle_id, p_renter => r.renter_id, p_due_at => r.pickup_at, p_dedupe => 'licence_province_confirm:' || r.booking_id || ':' || r.driver_id);
    n := n + 1;
  end loop;
  return n;
end $$;

-- no answer that counts yet: staff read so in plain words. The line is neither a pass nor a flag: it holds nothing and the normal review goes on
create function app.licence_province_unchecked(p_booking uuid, p_driver uuid) returns text
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select case when c.result in ('valid', 'not_valid', 'interlock', 'not_found') and not c.counts then 'a person looks it up first'
              when c.result = 'unclear' then 'the answer was not clear'
              when p.place = any (app.licence_places_checked()) then 'no answer yet'
              when p.place is null then 'we could not read where it was issued'
              else 'there is no check for the place that issued it yet' end
    from (select app.licence_number_in_use(p_booking, p_driver) as num offset 0) k
    cross join lateral (select app.licence_place(p_driver, k.num) as place offset 0) p
    left join lateral (select x.result, x.counts from licence_province_checks x where x.driver_id = p_driver and x.licence_number = k.num and x.result <> 'failed' order by x.checked_at desc limit 1) c on true
   where k.num is not null
$$;
select pg_temp.patch_fn('app.licence_checks(uuid, uuid)', $o$'asked ' || app.fmt_at((app.licence_province_last(p_booking, p_driver)).checked_at));
$o$, $n$'asked ' || app.fmt_at((app.licence_province_last(p_booking, p_driver)).checked_at));
  elsif app.licence_province_unchecked(p_booking, p_driver) is not null then   -- 8028
    v := v || jsonb_build_object('key', 'province', 'label', 'Not checked with the province', 'ok', null, 'detail', app.licence_province_unchecked(p_booking, p_driver));
$n$);
-- and it never stands in the way of an approval
-- an older "valid" is not shown over a newer answer that is still being looked at
select pg_temp.patch_fn('app.licence_checks(uuid, uuid)', $o$  if (app.licence_province_last(p_booking, p_driver)).id is not null then   -- 7948$o$,
  $n$  if (app.licence_province_last(p_booking, p_driver)).id is not null   -- 7948
     and (app.licence_province_why(p_booking, p_driver) is not null or not exists (select 1 from licence_province_checks c where c.driver_id = p_driver and not c.counts and c.result <> 'failed'
           and c.licence_number = app.licence_number_in_use(p_booking, p_driver) and c.checked_at > (app.licence_province_last(p_booking, p_driver)).checked_at)) then$n$);
select pg_temp.patch_fn('app.licence_all_pass(jsonb)', $o$(c ->> 'ok') is distinct from 'true'$o$, $n$(c ->> 'ok') is distinct from 'true' and not (c ->> 'key' = 'province' and c ->> 'ok' is null)$n$);
select pg_temp.patch_fn('app.id_review_reasons(uuid, uuid, uuid, uuid)', $o$(x ->> 'ok') is distinct from 'true' loop$o$, $n$(x ->> 'ok') is distinct from 'true' and not (x ->> 'key' = 'province' and x ->> 'ok' is null) loop$n$);

-- the job's claim: each licence is written down as asked before it is sent, so a crash or a second run never pays twice
create function public.server_licence_province_claim(p_source text, p_limit integer default 5) returns jsonb
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare
  r record;
  v_id uuid;
  v jsonb := '[]'::jsonb;
begin
  perform pg_advisory_xact_lock(hashtext('licence_province_claim'));
  perform app.licence_province_confirm_sweep();
  for r in select * from app.licence_province_due(p_limit) loop
    insert into licence_province_checks (driver_id, booking_id, licence_number, result, source, counts) values (r.driver_id, r.booking_id, r.licence_number, 'failed', p_source, false) returning id into v_id;
    v := v || jsonb_build_object('ask', v_id, 'number', r.licence_number, 'province', r.province);
  end loop;
  return v;
end $$;

-- the answer to one claim. p: ask; result (valid, not_valid, interlock, not_found, unclear, failed); reference; words (what an unclear answer said);
-- reason of a failure (key, credits, down)
create function public.server_licence_province_answer(p jsonb) returns jsonb
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare
  a licence_province_checks;
  v_result text := p ->> 'result';
begin
  select * into a from licence_province_checks where id = (p ->> 'ask')::uuid and result = 'failed' and not counts for update;
  if a.id is null then raise exception 'This ask is not open' using errcode = 'P0002'; end if;
  if coalesce(v_result, '') not in ('valid', 'not_valid', 'interlock', 'not_found', 'unclear', 'failed') then raise exception 'The answer is not one we know' using errcode = '22023'; end if;
  if v_result = 'failed' then
    -- a key or credits only the owner can put right, or three asks in a row with no answer
    if p ->> 'reason' in ('key', 'credits') or (select count(*) = 3 and bool_and(x.result = 'failed') from (select c.result from licence_province_checks c where c.source = a.source order by c.checked_at desc, c.id limit 3) x) then
      perform app.raise_task(p_type => 'licence_service_down', p_title => case p ->> 'reason' when 'key' then format('%s refuses our key: make a new one', a.source) when 'credits' then format('%s has no credits left: add some', a.source)
          else format('%s does not answer: licences are not checked', a.source) end,
        p_detail => case p ->> 'reason' when 'key' then 'Make a new key in Verifik (Settings, API Keys) and save it as the GitHub secret VERIFIK_TOKEN. It works from the next release.'
          when 'credits' then 'Add credits in Verifik. The checks start again by themselves within 6 hours.' else 'Nothing to do if it is short: the site keeps trying and closes this by itself.' end || ' Until then licences are not checked with the province; bookings and pickups go on.',
        p_dedupe => 'licence_service_down');
    end if;
    return jsonb_build_object('ok', true, 'acted', false);
  end if;
  if v_result <> 'unclear' then update tasks set status = 'done', completed_at = now(), completion_note = 'The service answers again' where task_type = 'licence_service_down' and status in ('open', 'in_progress', 'waiting'); end if;
  delete from licence_province_checks where id = a.id;
  if v_result = 'valid' or (v_result <> 'unclear' and app.licence_province_trusted(a.source)) then
    return public.server_licence_province_record(jsonb_build_object('booking_id', a.booking_id, 'driver_id', a.driver_id, 'licence_number', a.licence_number, 'result', v_result, 'source', a.source, 'reference', p ->> 'reference'));
  end if;
  insert into licence_province_checks (driver_id, booking_id, licence_number, result, source, reference, counts)
  values (a.driver_id, a.booking_id, a.licence_number, v_result, a.source, left(nullif(btrim(coalesce(p ->> 'reference', p ->> 'words', '')), ''), 80), false);
  perform app.licence_province_confirm_sweep();
  return jsonb_build_object('ok', true, 'acted', false);
end $$;
-- the last photo of a driver is gone: so is every ask about them, also one with a number that was only typed in (7948 deleted the numbers it had read)
select pg_temp.patch_fn('app.licence_reads_purge()', $o$    delete from licence_reads where document_id = new.id;$o$, $n$    delete from licence_province_checks c   -- 8028
     where c.driver_id in (select u.driver_id from verification_uploads u where u.document_id = new.id and u.kind in ('licence_front', 'licence_back') union select l.driver_id from licence_reads l where l.document_id = new.id)
       and not exists (select 1 from verification_uploads u join documents d on d.id = u.document_id where u.driver_id = c.driver_id and u.kind in ('licence_front', 'licence_back') and d.id <> new.id and d.purged_at is null)
       and not exists (select 1 from licence_reads k where k.driver_id = c.driver_id and k.document_id is distinct from new.id);
    delete from licence_reads where document_id = new.id;$n$);
insert into public.task_rules (task_type, queue, title, priority, due_kind, auto_close, auto_close_note, admin_only) values
  ('licence_province_confirm', 'fleet', 'Look a licence up on the page of its licence office', 'urgent', 'none', 'person', 'Only a person can read that page: Ontario''s refuses automated use. Closed by itself when the licence is valid or the booking ended', null),
  ('licence_service_down', 'admin', 'Licences are not checked with the province', 'high', 'none', 'expires', 'The next answer of the service closes it', 'only the owner can renew the key or add credits');

revoke all on function app.licence_issuer_province(text), app.licence_province_trusted(text), app.licence_place(uuid, text), app.licence_places_checked(), app.licence_province_unchecked(uuid, uuid), app.licence_province_confirm_sweep(), app.licence_province_due(integer, timestamptz, text[]), public.server_licence_province_claim(text, integer), public.server_licence_province_answer(jsonb) from public, anon, authenticated;
grant execute on function app.licence_issuer_province(text), app.licence_province_trusted(text), app.licence_place(uuid, text), app.licence_places_checked(), app.licence_province_unchecked(uuid, uuid), app.licence_province_confirm_sweep(), app.licence_province_due(integer, timestamptz, text[]), public.server_licence_province_claim(text, integer), public.server_licence_province_answer(jsonb) to service_role;
