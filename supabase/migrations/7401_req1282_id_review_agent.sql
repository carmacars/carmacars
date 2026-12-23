-- 7401 (REQ-1282, Abbas Dec 22: "make sure the agents are approving IDs"). A renter's ID was approved on Dec 12; 13 seconds
-- later the renter sent a new selfie, which put the check back to pending, and it waited 10 days, to the pickup.
--   1. The site's ID check decides in the name of the customer service agent (agent_roles cs, its account and its switch:
--      switched off in Admin > Agents, every ID waits for a person as before). For each driver whose licence front, back and
--      selfie are all in, the server compares the portrait on the licence with the person in the selfie, and the database
--      decides. Approved only when every one of these holds: every check of the licence reader (0602) on the photos that are on
--      file now, the licence number read on both sides and the same, the first and last name of the driver, a licence valid
--      past the return, and the face answer "same". Anything else goes to a person: the To do verify_renter says why. It
--      never rejects, and never decides a proof of coverage. One decision for each set of photos: a new photo is checked again.
--      Nothing is approved until the face comparison is proven on this site's own photos (id_face_trials): it runs first on IDs
--      a person approved and on licences put next to the selfie of another person. While fewer than 60 such mismatched pairs
--      are answered, or one of them was called "same", every ID waits for a person as before.
--   2. An ID still waiting from 2 hours before the pickup to 3 hours after raises the urgent alert of REQ-1274, repeated every
--      10 minutes until a person takes the To do renter_id_pickup, the ID is decided or the car is handed over.
--   3. The connector tool review_document: an Admin approves or rejects one uploaded document. Refused to every agent key.
-- No applied migration is edited: functions are wrapped, or patched from their live text. SCHEMA_MARKER 7401.

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7401: the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;
create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

-- ================================================================ 1. the check
create table id_reviews (
  id           uuid primary key default gen_random_uuid(),
  booking_id   uuid not null references bookings (id) on delete cascade,
  driver_id    uuid not null references drivers (id) on delete cascade,
  front_upload uuid not null references verification_uploads (id) on delete cascade,
  back_upload  uuid not null references verification_uploads (id) on delete cascade,
  selfie_upload uuid not null references verification_uploads (id) on delete cascade,
  face         text not null check (face in ('same', 'different', 'unsure', 'no_answer')),
  decision     text not null check (decision in ('approved', 'person', 'retry')),
  reasons      text[] not null default '{}',
  model        text,   -- the model that compared the faces
  created_at   timestamptz not null default now()
);
comment on table id_reviews is '7401 (REQ-1282): each run of the ID check on one set of photos (front, back, selfie): the face answer, the decision and why a person must look.';
create index on id_reviews (booking_id, driver_id, created_at desc);
create index on id_reviews (driver_id);
create index on id_reviews (front_upload);
create index on id_reviews (back_upload);
create index on id_reviews (selfie_upload);
alter table id_reviews enable row level security;
create policy admin_all on id_reviews for all to authenticated using (app.is_admin()) with check (app.is_admin());
revoke all on id_reviews from public, anon;
create trigger audit_id_reviews after insert or update or delete on id_reviews for each row execute function app.audit_row();

-- a read counts for the photo that was read, never for a newer one sent meanwhile: the reader gives the file's sha256
select pg_temp.patch_fn('app.licence_read_record(jsonb)'::regprocedure,
  $o$  select * into u from verification_uploads where booking_id = v_b and driver_id = v_d and kind = p ->> 'side' and status in ('submitted', 'approved')
   order by uploaded_at desc limit 1;$o$,
  $n$  if nullif(p ->> 'sha256', '') is null then
    select * into u from verification_uploads where booking_id = v_b and driver_id = v_d and kind = p ->> 'side' and status in ('submitted', 'approved')
     order by uploaded_at desc limit 1;
  else   -- 7401 (REQ-1282)
    select x.* into u from verification_uploads x join documents d on d.id = x.document_id
     where x.booking_id = v_b and x.driver_id = v_d and x.kind = p ->> 'side' and d.sha256 = p ->> 'sha256' order by x.uploaded_at desc limit 1;
  end if;$n$);

-- the proof of the face comparison, for each model: match = a licence and a selfie a person approved together, mismatch = a
-- licence and the selfie of another person near the same age, rejected = a selfie a person rejected (counted, decides nothing)
create table id_face_trials (
  id            uuid primary key default gen_random_uuid(),
  kind          text not null check (kind in ('match', 'mismatch', 'rejected')),
  front_upload  uuid references verification_uploads (id) on delete set null,   -- the row stays: a wrong "same" is never forgotten
  selfie_upload uuid references verification_uploads (id) on delete set null,
  model         text,   -- the model that answered, as the provider names it; empty until it did
  answer        text not null default 'no_answer' check (answer in ('same', 'different', 'unsure', 'no_answer')),
  created_at    timestamptz not null default now()
);
comment on table id_face_trials is '7401 (REQ-1282): the face comparison tried on known pairs before it may approve an ID. Nothing here changes an ID.';
create index on id_face_trials (front_upload, selfie_upload);
create index on id_face_trials (selfie_upload);
alter table id_face_trials enable row level security;
create policy admin_all on id_face_trials for all to authenticated using (app.is_admin()) with check (app.is_admin());
revoke all on id_face_trials from public, anon;
create trigger audit_id_face_trials after insert or update or delete on id_face_trials for each row execute function app.audit_row();

-- the model that answered last: each model is proven by itself, and a change of model on the server is seen from its first answer
create function app.id_face_model() returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select x.model from (select t.model, t.created_at from id_face_trials t where t.model is not null
                       union all select i.model, i.created_at from id_reviews i where i.model is not null) x order by x.created_at desc limit 1
$$;

-- may this model approve? After 60 different mismatched pairs answered with not one "same", and 10 matching pairs answered.
-- One mismatch called "same" closes it for that model for good. Pairs are counted, not runs.
create function app.id_face_proven(p_model text) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(p_model <> ''
     and (select count(distinct coalesce(t.front_upload::text || t.selfie_upload::text, t.id::text)) filter (where t.kind = 'mismatch') >= 60
             and count(*) filter (where t.kind = 'mismatch' and t.answer = 'same') = 0
             and count(distinct coalesce(t.front_upload::text || t.selfie_upload::text, t.id::text)) filter (where t.kind = 'match') >= 10
            from id_face_trials t where t.model = p_model and t.answer <> 'no_answer'), false)
$$;

-- the pairs still to try with the model in use: 30 matches, 100 mismatches, 20 rejected selfies at most. A pair without an
-- answer waits 10 minutes, and a day after 3 tries, so one bad pair or an outage never stops the others.
create function app.id_face_trial_due(p_limit integer default 8) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  with up as (
    select u.id, u.booking_id, u.driver_id, u.kind, u.status, u.uploaded_at, d.storage_path,
           lower(btrim(bd.full_name)) as who, bd.date_of_birth as born, regexp_replace(upper(coalesce(bd.licence_number, '')), '[^A-Z0-9]', '', 'g') as num
      from verification_uploads u join documents d on d.id = u.document_id and d.storage_path is not null and d.purged_at is null and d.removed_at is null
      join booking_drivers bd on bd.booking_id = u.booking_id and bd.driver_id = u.driver_id
     where u.kind in ('licence_front', 'selfie') and u.status in ('approved', 'rejected') and u.reviewed_by is not null
       and not exists (select 1 from agent_roles a where a.user_id = u.reviewed_by)   -- a person decided it
  ), ok as (   -- one licence and one selfie for each driver, from the same booking, both approved by a person
    select distinct on (f.driver_id) f.driver_id, f.id as front, f.storage_path as front_path, s.id as selfie, s.storage_path as selfie_path, f.who, f.born, f.num
      from up f join up s on s.booking_id = f.booking_id and s.driver_id = f.driver_id and s.kind = 'selfie' and s.status = 'approved'
     where f.kind = 'licence_front' and f.status = 'approved' order by f.driver_id, s.uploaded_at desc, f.uploaded_at desc, f.id, s.id
  ), pairs as (
    (select 'match' as kind, front, front_path, selfie, selfie_path from ok order by front limit 30)
    union all
    (select 'mismatch', a.front, a.front_path, b.selfie, b.selfie_path from ok a
       cross join lateral (select o.selfie, o.selfie_path from ok o
                            where o.driver_id <> a.driver_id and o.who <> a.who and o.born <> a.born and (o.num = '' or o.num <> a.num)
                            order by abs(o.born - a.born), o.selfie limit 5) b
      order by a.front, b.selfie limit 100)
    union all
    (select 'rejected', f.id, f.storage_path, s.id, s.storage_path from up s
       cross join lateral (select x.id, x.storage_path from up x where x.kind = 'licence_front' and x.status = 'approved'
                              and x.booking_id = s.booking_id and x.driver_id = s.driver_id order by x.uploaded_at desc, x.id limit 1) f
      where s.kind = 'selfie' and s.status = 'rejected' order by s.id limit 20)
  )
  select coalesce(jsonb_agg(to_jsonb(q)), '[]'::jsonb) from (
    select p.* from pairs p
     where not exists (select 1 from id_face_trials t where t.front_upload = p.front and t.selfie_upload = p.selfie and t.model = app.id_face_model() and t.answer <> 'no_answer')
       and not exists (select 1 from id_face_trials t where t.front_upload = p.front and t.selfie_upload = p.selfie and t.answer = 'no_answer' and t.created_at > now() - interval '10 minutes')
       and (select count(*) from id_face_trials t where t.front_upload = p.front and t.selfie_upload = p.selfie and t.answer = 'no_answer' and t.created_at > now() - interval '1 day') < 3
     order by p.front, p.selfie limit greatest(1, least(coalesce(p_limit, 8), 20))) q
$$;

-- the run takes its pairs: each try is written down before the photos are opened (as id_review_claim does)
create function app.id_face_trial_claim(p_limit integer default 8) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  d jsonb;
  v uuid;
  o jsonb := '[]'::jsonb;
begin
  perform pg_advisory_xact_lock(hashtext('id_face_trial_claim'));
  for d in select x from jsonb_array_elements(app.id_face_trial_due(p_limit)) x loop
    insert into id_face_trials (kind, front_upload, selfie_upload) values (d ->> 'kind', (d ->> 'front')::uuid, (d ->> 'selfie')::uuid) returning id into v;
    o := o || (d || jsonb_build_object('id', v));
  end loop;
  return o;
end $$;

create function app.id_face_trial_record(p jsonb) returns void
language sql security definer set search_path = public, app, pg_temp as $$
  update id_face_trials set model = left(p ->> 'model', 120), answer = p ->> 'answer'
   where id = (p ->> 'id')::uuid and answer = 'no_answer' and p ->> 'answer' in ('same', 'different', 'unsure') and nullif(p ->> 'model', '') is not null
$$;

-- the account the check decides as: the customer service agent, while it is switched on and may review
create function app.id_review_agent() returns uuid
language sql stable security definer set search_path = public, app, pg_temp as $$
  select r.user_id from agent_roles r where r.role = 'cs' and r.enabled and r.user_id is not null
     and (app.user_is_admin(r.user_id) or app.user_va_has(r.user_id, 'cs'))
$$;

-- the photos on file now: the newest front, back and selfie of a driver that count (waiting or approved)
create function app.id_review_set(p_booking uuid, p_driver uuid, out front uuid, out back uuid, out selfie uuid, out waiting integer, out newest timestamptz)
language sql stable security definer set search_path = public, app, pg_temp as $$
  with u as (select distinct on (x.kind) x.id, x.kind, x.status, x.uploaded_at from verification_uploads x
              where x.booking_id = p_booking and x.driver_id = p_driver and x.kind in ('licence_front', 'licence_back', 'selfie')
                and x.status in ('submitted', 'approved') order by x.kind, x.uploaded_at desc, x.id)
  select (select id from u where kind = 'licence_front'), (select id from u where kind = 'licence_back'), (select id from u where kind = 'selfie'),
         (select count(*)::integer from u where status = 'submitted'), (select max(uploaded_at) from u)
$$;

-- the drivers to check now, the nearest pickup first. The licence reader has 15 minutes to read a new photo first. A model
-- that did not answer is asked again after 10 minutes, 3 times at most (id_review_claim).
create function app.id_review_due(p_limit integer default 4, p_now timestamptz default now()) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('booking', x.booking_id, 'driver', x.driver_id, 'front', x.front, 'back', x.back, 'selfie', x.selfie,
           'front_path', (select d.storage_path from verification_uploads u join documents d on d.id = u.document_id where u.id = x.front),
           'selfie_path', (select d.storage_path from verification_uploads u join documents d on d.id = u.document_id where u.id = x.selfie))
           order by x.pickup_at), '[]'::jsonb)
    from (
      select b.id as booking_id, c.driver_id, b.pickup_at, s.front, s.back, s.selfie
        from (select distinct u.booking_id, u.driver_id from verification_uploads u
               where u.status = 'submitted' and u.kind in ('licence_front', 'licence_back', 'selfie') and u.driver_id is not null) c
        join bookings b on b.id = c.booking_id
        cross join lateral app.id_review_set(c.booking_id, c.driver_id) s
       where app.id_review_agent() is not null and app.id_face_proven(app.id_face_model())
         and b.status::text in ('requested', 'offered', 'tentative', 'pending_payment', 'confirmed', 'on_rent') and b.return_at > p_now
         and s.front is not null and s.back is not null and s.selfie is not null and s.waiting > 0
         and (s.newest < p_now - interval '15 minutes'
              or (exists (select 1 from licence_reads r where r.upload_id = s.front) and exists (select 1 from licence_reads r where r.upload_id = s.back)))
         and not exists (select 1 from id_reviews i where i.front_upload = s.front and i.back_upload = s.back and i.selfie_upload = s.selfie
                           and (i.decision <> 'retry' or i.created_at > p_now - interval '10 minutes'))
       order by b.pickup_at limit greatest(1, least(coalesce(p_limit, 4), 10))) x
$$;

-- why a person must look at this licence: empty when everything on it agrees
create function app.id_review_reasons(p_booking uuid, p_driver uuid, p_front uuid, p_back uuid) returns text[]
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  bd booking_drivers;
  fr licence_reads;
  bk licence_reads;
  c jsonb;
  k jsonb := app.licence_known(p_booking, p_driver);
  v text[] := '{}';
  v_name text;
  v_first text;
  v_last text;
  v_exp date;
  v_ret date := (select app.local_date(b.return_at) from bookings b where b.id = p_booking);
begin
  select * into bd from booking_drivers where booking_id = p_booking and driver_id = p_driver;
  if bd.id is null then return array['The driver is not on the booking']; end if;
  select * into fr from licence_reads where upload_id = p_front order by created_at desc limit 1;
  select * into bk from licence_reads where upload_id = p_back order by created_at desc limit 1;
  if fr.id is null or fr.quality <> 'ok' then v := v || 'The front of the licence could not be read'::text; end if;
  if bk.id is null or bk.quality <> 'ok' then v := v || 'The back of the licence could not be read'::text; end if;
  if cardinality(v) > 0 then return v; end if;
  if fr.licence_number is null or bk.licence_number is null
     or regexp_replace(upper(fr.licence_number), '[^A-Z0-9]', '', 'g') <> regexp_replace(upper(bk.licence_number), '[^A-Z0-9]', '', 'g') then
    v := v || 'The licence number was not read the same on both sides'::text;
  end if;
  -- the name printed on each side, against the driver on the booking: every word is compared whole
  v_name := ' ' || lower(btrim(regexp_replace(coalesce(bd.full_name, ''), '[^[:alnum:]]+', ' ', 'g'))) || ' ';
  v_first := split_part(lower(btrim(regexp_replace(coalesce(bk.first_name, fr.first_name, ''), '[^[:alnum:]]+', ' ', 'g'))), ' ', 1);
  v_last := lower(btrim(regexp_replace(coalesce(bk.last_name, fr.last_name, ''), '[^[:alnum:]]+', ' ', 'g')));
  if v_first = '' or v_last = '' or position(' ' || v_first || ' ' in v_name) = 0 or position(' ' || v_last || ' ' in v_name) = 0 then
    v := v || 'The name on the licence is not clearly the driver''s'::text;
  end if;
  v_exp := least(fr.expires_on, bk.expires_on);
  if v_exp is null or v_exp <= v_ret then v := v || 'The licence is not valid past the return'::text; end if;
  if coalesce(bk.date_of_birth, fr.date_of_birth) is null or bd.date_of_birth is null
     or coalesce(bk.date_of_birth, bd.date_of_birth) <> bd.date_of_birth or coalesce(fr.date_of_birth, bd.date_of_birth) <> bd.date_of_birth then
    v := v || 'The date of birth is not clearly the driver''s'::text;
  end if;
  -- a back read without its barcode that carries a name is a front sent twice (the back of a licence prints no name)
  if bk.source <> 'barcode' and bk.last_name is not null then v := v || 'The back photo may be the front of the licence'::text; end if;
  -- the lines below use the best read of every photo ever sent: it must say what the photos on file now say
  if coalesce(bk.licence_class, fr.licence_class) is distinct from k ->> 'licence_class' or coalesce(bk.issuer, fr.issuer) is distinct from k ->> 'issuer'
     or coalesce(bk.licence_number, fr.licence_number) is distinct from k ->> 'licence_number'
     or coalesce(bk.date_of_birth, fr.date_of_birth) is distinct from (k ->> 'date_of_birth')::date
     or coalesce(bk.expires_on, fr.expires_on) is distinct from (k ->> 'expires_on')::date then
    v := v || 'An earlier photo of the licence says something else'::text;
  end if;
  -- every line of the licence reader must pass; a line that could not be read does not
  for c in select x from jsonb_array_elements(app.licence_checks(p_booking, p_driver)) x where (x ->> 'ok') is distinct from 'true' loop
    v := v || left(format('Not clear: %s', c ->> 'label'), 160);
  end loop;
  return v;
end $$;

-- the decision. p: booking, driver, front, back, selfie (as id_review_due gave them), face. The database decides; the caller
-- only brings the face answer. Photos changed since, or decided meanwhile by a person: nothing is done.
create function app.id_review_record(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  s record;
  u record;
  v_agent uuid := app.id_review_agent();
  v_driver uuid := (p ->> 'driver')::uuid;
  v_face text := case when p ->> 'face' in ('same', 'different', 'unsure') then p ->> 'face' else 'no_answer' end;
  v_reasons text[];
  v_decision text;
  v_name text;
  v_task uuid;
begin
  if v_agent is null then return jsonb_build_object('decision', 'off'); end if;
  select * into b from bookings where id = (p ->> 'booking')::uuid for update;
  if b.id is null or b.status::text not in ('requested', 'offered', 'tentative', 'pending_payment', 'confirmed', 'on_rent') then return jsonb_build_object('decision', 'gone'); end if;
  select * into s from app.id_review_set(b.id, v_driver);
  if s.front is distinct from (p ->> 'front')::uuid or s.back is distinct from (p ->> 'back')::uuid or s.selfie is distinct from (p ->> 'selfie')::uuid
     or s.front is null or s.back is null or s.selfie is null or s.waiting = 0 then
    return jsonb_build_object('decision', 'changed');
  end if;
  if exists (select 1 from id_reviews i where i.front_upload = s.front and i.back_upload = s.back and i.selfie_upload = s.selfie and i.decision <> 'retry') then
    return jsonb_build_object('decision', 'already');
  end if;
  -- the comparison is not proven, or another model answered than the proven one: nothing is decided, a person does as before.
  -- The answer's model is kept on the try, so the pairs are tried with it (id_face_model).
  if not app.id_face_proven(case when v_face = 'no_answer' then app.id_face_model() else p ->> 'model' end) then
    update id_reviews i set model = left(nullif(p ->> 'model', ''), 120), created_at = clock_timestamp()
     where i.id = (select x.id from id_reviews x where x.front_upload = s.front and x.back_upload = s.back and x.selfie_upload = s.selfie order by x.created_at desc limit 1);
    return jsonb_build_object('decision', 'not_proven');
  end if;
  v_reasons := app.id_review_reasons(b.id, v_driver, s.front, s.back);
  v_reasons := v_reasons || case v_face when 'same' then '{}'::text[]
                                        when 'different' then array['The selfie may show a different person than the licence']
                                        when 'unsure' then array['The selfie and the licence photo could not be matched with certainty']
                                        else array['The face check did not answer'] end;
  -- only the missing answer keeps it from being approved: ask again, twice
  v_decision := case when cardinality(v_reasons) = 0 then 'approved'
                     when v_face = 'no_answer' and cardinality(v_reasons) = 1
                          and (select count(*) from id_reviews i where i.front_upload = s.front and i.back_upload = s.back and i.selfie_upload = s.selfie) < 3 then 'retry'
                     else 'person' end;
  if v_decision = 'retry' then return jsonb_build_object('decision', v_decision, 'reasons', to_jsonb(v_reasons)); end if;   -- the try is on file (id_review_claim)
  if v_decision = 'approved' then
    begin
      for u in select x.id from verification_uploads x where x.id in (s.front, s.back, s.selfie) and x.status = 'submitted' order by x.uploaded_at, x.id loop
        perform app.review_verification_upload(u.id, v_agent, true, null);
      end loop;
    exception when others then   -- a refused approval is a person's to settle, never tried again and again
      raise warning '7401: ID approval refused: %', sqlstate;
      v_decision := 'person'; v_reasons := array['Everything agrees, but the approval could not be saved'];
    end;
  end if;
  insert into id_reviews (booking_id, driver_id, front_upload, back_upload, selfie_upload, face, decision, reasons, model)
  values (b.id, v_driver, s.front, s.back, s.selfie, v_face, v_decision, v_reasons, left(nullif(p ->> 'model', ''), 120));
  if v_decision = 'approved' then
    perform app.log_booking_event(b.id, 'licence_auto_approved', b.status::text, b.status::text, null,
      'ID approved by the customer service agent: every licence check passed and the selfie matches the licence', v_agent, 'system', jsonb_build_object('driver_id', v_driver));
  elsif v_decision = 'person' then
    select full_name into v_name from booking_drivers where booking_id = b.id and driver_id = v_driver;
    v_task := app.raise_task(p_type => 'verify_renter', p_title => format('Booking %s: identity documents or coverage proof to review', b.booking_number),
      p_booking => b.id, p_vehicle => b.vehicle_id, p_renter => b.renter_id,
      p_due_at => least(greatest(b.pickup_at - interval '4 hours', now() + interval '1 hour'), now() + interval '24 hours'),
      p_dedupe => 'verify_renter:' || b.id);
    -- the To do may be open already: it says what this driver's ID needs, and is urgent when the pickup is within a day
    update tasks t set detail = left(concat_ws(E'\n', format('ID of %s, a person must look: %s.', coalesce(v_name, 'the driver'), array_to_string(v_reasons, '; ')),
             (select string_agg(l, E'\n' order by n) from regexp_split_to_table(t.detail, E'\n') with ordinality x (l, n)
               where l <> '' and not starts_with(l, format('ID of %s, a person must look:', coalesce(v_name, 'the driver'))))), 1000),
           priority = case when b.pickup_at < now() + interval '24 hours' then 'urgent' else t.priority end
     where t.id = v_task and t.status in ('open', 'in_progress', 'waiting');
  end if;
  return jsonb_build_object('decision', v_decision, 'reasons', to_jsonb(v_reasons));
end $$;

-- the run takes its work: the try is written down before the photos are opened, so a run that dies counts as one and never
-- holds up the others. After 3 tries without an answer a person looks.
create function app.id_review_claim(p_limit integer default 4) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  d jsonb;
  v jsonb := '[]'::jsonb;
begin
  perform pg_advisory_xact_lock(hashtext('id_review_claim'));
  for d in select x from jsonb_array_elements(app.id_review_due(p_limit)) x loop
    if (select count(*) from id_reviews i where i.front_upload = (d ->> 'front')::uuid and i.back_upload = (d ->> 'back')::uuid and i.selfie_upload = (d ->> 'selfie')::uuid) >= 3 then
      perform app.id_review_record(d || '{"face": "no_answer"}');
    else
      insert into id_reviews (booking_id, driver_id, front_upload, back_upload, selfie_upload, face, decision, reasons)
      values ((d ->> 'booking')::uuid, (d ->> 'driver')::uuid, (d ->> 'front')::uuid, (d ->> 'back')::uuid, (d ->> 'selfie')::uuid, 'no_answer', 'retry', array['The face check did not answer']);
      v := v || d;
    end if;
  end loop;
  return v;
end $$;

create function public.server_id_review_due(p_limit integer) returns jsonb
language sql security definer set search_path = public, app, pg_temp as $$ select app.id_review_claim(p_limit) $$;
create function public.server_id_review_record(p jsonb) returns jsonb
language sql security definer set search_path = public, app, pg_temp as $$ select app.id_review_record(p) $$;

create function public.server_id_face_trial_due(p_limit integer) returns jsonb
language sql security definer set search_path = public, app, pg_temp as $$ select app.id_face_trial_claim(p_limit) $$;
create function public.server_id_face_trial_record(p jsonb) returns void
language sql security definer set search_path = public, app, pg_temp as $$ select app.id_face_trial_record(p) $$;

alter function app.server_jobs_due() rename to server_jobs_due_pre7401;
create function app.server_jobs_due() returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  return app.server_jobs_due_pre7401() || case when jsonb_array_length(app.id_review_due(1)) > 0 or jsonb_array_length(app.id_face_trial_due(1)) > 0 then '{"id_review": true}'::jsonb else '{}'::jsonb end;
end $$;
select pg_temp.copy_grants('app.server_jobs_due()'::regprocedure, 'app.server_jobs_due_pre7401()'::regprocedure);

-- the site decides IDs now: an agent run on this To do could only hand it back (it has no tool for it), so none is queued
select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure,
  $o$       and t.queue <> 'admin'
$o$,
  $n$       and t.queue <> 'admin'
       and t.task_type <> 'verify_renter'   -- 7401 (REQ-1282)
$n$);

-- ================================================================ 2. the pickup is near and the ID still waits
insert into task_rules (task_type, queue, title, priority, auto_close, auto_close_note)
values ('renter_id_pickup', 'cs', 'The pickup is near and the renter''s ID is not decided', 'urgent', 'expires', null)
on conflict (task_type) do nothing;
update staff_alert_rules
   set label = 'A renter is waiting at pickup, or the pickup is near and the agreement is not signed or the ID is not decided',
       hint = 'Repeats every 10 minutes until someone takes the To do, it is settled or the handover is recorded.'
 where rule = 'renter_waiting_at_pickup';

create function app.id_pickup_sweep(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r record;
  t tasks;
  v_task uuid;
  v_title text;
  n integer := 0;
begin
  update tasks x set status = 'done', completed_at = p_now,
         completion_note = case when b.handed_over_at is not null then 'The car was handed over' when b.status <> 'confirmed' then 'The booking is ' || b.status else 'The ID was decided' end
    from bookings b
   where x.task_type = 'renter_id_pickup' and x.status in ('open', 'in_progress', 'waiting') and b.id = x.booking_id
     and (b.handed_over_at is not null or b.status <> 'confirmed'
          or not exists (select 1 from verification_uploads u where u.booking_id = b.id and u.status = 'submitted' and u.kind in ('licence_front', 'licence_back', 'selfie')));
  for r in select b.id, b.booking_number, b.pickup_at, b.vehicle_id, b.renter_id from bookings b
            where b.status = 'confirmed' and b.handed_over_at is null and b.booking_type <> 'owner' and not coalesce(b.is_placeholder, false)
              and b.pickup_at between p_now - interval '3 hours' and p_now + interval '2 hours'
              and exists (select 1 from verification_uploads u where u.booking_id = b.id and u.status = 'submitted' and u.kind in ('licence_front', 'licence_back', 'selfie')) loop
    v_title := format('%s: the renter''s ID is waiting for a decision', r.booking_number);
    v_task := app.raise_task(p_type => 'renter_id_pickup', p_title => v_title,
      p_detail => format('Pickup %s at %s. Open the booking, Documents, look at the licence and the selfie, and approve or reject them. The car cannot be released until then.',
                         app.fmt_at(r.pickup_at), app.booking_leg_place(r.id, 'pickup')),
      p_booking => r.id, p_vehicle => r.vehicle_id, p_renter => r.renter_id, p_priority => 'urgent', p_queue => 'cs',
      p_dedupe => 'renter_id_pickup:' || r.id || ':' || extract(epoch from r.pickup_at)::bigint);
    select * into t from tasks where id = v_task;
    continue when t.id is null or t.assigned_to is not null or t.status <> 'open';   -- a person took it
    perform app.staff_alert('renter_waiting_at_pickup', 'booking', r.id, 'id:' || (floor(extract(epoch from p_now) / 600))::bigint, v_title,
      format('Pickup %s. The car cannot be released until the ID is approved.', app.fmt_at(r.pickup_at)),
      jsonb_build_object('booking_id', r.id, 'booking_number', r.booking_number, 'task_id', v_task,
        'assigned_to', (select j.assigned_to from field_jobs j where j.booking_id = r.id and j.kind in ('handover', 'delivery') and j.status not in ('cancelled', 'done') order by j.scheduled_at limit 1)));
    n := n + 1;
  end loop;
  return n;
end $$;
select pg_temp.patch_fn('app.notify_reminders(timestamptz)'::regprocedure,
  $o$    raise warning '7392: unsigned pickup sweep failed: %', sqlerrm;
  end;$o$,
  $n$    raise warning '7392: unsigned pickup sweep failed: %', sqlerrm;
  end;
  begin
    v := v + app.id_pickup_sweep(p_now);   -- 7401 (REQ-1282)
  exception when others then
    raise warning '7401: ID pickup sweep failed: %', sqlerrm;
  end;$n$);

-- ================================================================ 3. the connector: an Admin decides one document
alter function app.api_action(text) rename to api_action_pre7401;
create function app.api_action(p_tool text) returns jsonb
language sql immutable set search_path = public, app, pg_temp as $$
  select case p_tool
    when 'review_document' then '{"call":"ops_do","name":"doc_review_upload","target":"verification_upload"}'::jsonb
    else app.api_action_pre7401(p_tool) end
$$;
select pg_temp.copy_grants('app.api_action(text)'::regprocedure, 'app.api_action_pre7401(text)'::regprocedure);
alter function app.api_target(text, jsonb) rename to api_target_pre7401;
create function app.api_target(p_target text, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if p_target = 'verification_upload' then
    return (select jsonb_build_object('booking_number', b.booking_number, 'driver', (select d.full_name from drivers d where d.id = u.driver_id), 'kind', u.kind,
                     'status', u.status, 'uploaded_at', u.uploaded_at, 'id_status', (select v.status from identity_verifications v where v.id = u.identity_verification_id))
              from verification_uploads u join bookings b on b.id = u.booking_id where u.id::text = p ->> 'upload');
  end if;
  return app.api_target_pre7401(p_target, p);
end $$;
select pg_temp.copy_grants('app.api_target(text, jsonb)'::regprocedure, 'app.api_target_pre7401(text, jsonb)'::regprocedure);
select pg_temp.patch_fn('app.agent_guard(text, text, boolean)'::regprocedure,
  $o$if p_tool = 'airwallex_dispute_submit' and$o$, $n$if p_tool in ('airwallex_dispute_submit', 'review_document') and$n$);

-- ================================================================ privileges: the server only
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where (n.nspname = 'app' and p.proname in ('id_review_agent', 'id_review_set', 'id_review_due', 'id_review_claim', 'id_review_reasons', 'id_review_record', 'id_pickup_sweep', 'id_face_proven', 'id_face_model', 'id_face_trial_due', 'id_face_trial_claim', 'id_face_trial_record',
                                                       'server_jobs_due_pre7401', 'api_action_pre7401', 'api_target_pre7401'))
               or (n.nspname = 'public' and p.proname in ('server_id_review_due', 'server_id_review_record', 'server_id_face_trial_due', 'server_id_face_trial_record')) loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;

-- GUIDES 7401 START (generated by supabase/seed/gen-guides.mjs from docs/guides/content; do not edit by hand)
select app.guide_release_section('va', 'customer-service', 'chapter', 'your-workday', 'You answer requests with offers, quote callers, reply to renters, look renters up, and review owner forms. You are often the renter''s first person. There is no commission for customer service, but your help is credited on the booking (Helped by) and on your scorecard.

Your rail: Queue, Today, Requests, New quote, Renter messages, Find a renter, Calendar, Listings, Similar cars, Owners and enquiries, Owner forms and Scorecard.

## Answer a request

1. Open **Requests and offers**: one queue (the numbers at the top are filters; **Active** always shows everything), the most urgent first, with how long each renter has waited, the countdown to the 2 hours the site promises, the car''s photo, the renter with **Call** and **Text**, the licence and one button (**Send offer**, **Follow up** or **Open**). Filter by Active, New, Asked the renter, Changes asked, Offer out, Not paid or Expired; an expired offer moves to Expired after 48 hours.
2. Waiting shows how long the renter has waited. Open the booking number.

![](/guides/img/va-cs-03-requests-desktop-b3c66d25.jpg "desktop; size: 1440 640; address: carmacars.ca/va/requests; pins: 1 27.1 17.5, 2 52.8 32.8")

3. On the Review tab, check the request: the car is free, the renter, the places. The offer is already filled in from the request and the rate sheet.
4. Only if something must change: open Change the car, dates, price or extras (only if needed), change it, then **Save without sending** (or **Send the offer** when it is ready).
5. Add a message and press **Send the offer**. Within your limit you can also use **Approve (within my limit)** or **Approve and send the pay link**.
6. Can''t do it? **Decline** with Reason and any alternative. Need to know more? **Ask the renter**.

![](/guides/img/va-cs-04-booking-review-desktop-52c68a73.jpg "desktop; size: 1440 1000; address: carmacars.ca/va/bookings/CC-10069?tab=review; pins: 3 69.4 24.0, 4 95.8 98.0")

> Watch out: Never trust only what a renter says about dates, prices, payments or promises. Before you confirm or change one, check the booking or offer, the agreement, the payments and our own messages and calls. If our records do not show it, say what they show and ask an Admin. The agents follow the same rule.

> Tip: Reply within 5 minutes: send the offer, or ask the renter what you need. That is the "First reply in opening hours" measure on your scorecard. Requests waiting longer show in red.

Opening a request takes it for you: the others see "Being answered by" your name and cannot answer it until you send, decline or leave (20 minutes, renewed while you work). One someone else holds shows who, with the buttons off; it opens to you when their claim runs out, or ask an Admin to take it over. Sales: a request from the website shows "Opens to you at" a time for its first 15 minutes, and a To do task says when it opens; after that whoever opens it first answers it, customer service included.

## An enquiry on an example car

Some cars on the site are marked "Example car": samples that show the kind of cars we rent. A request on one is an enquiry, never a booking.

1. The task Suggest a similar real car comes to To do with the enquiry number (EQ-1001 and up), the car asked for, the dates and the contact. When a real car was free for those dates, the task names it after **Free:** (the same make and model first, else the same class and body at a similar price), and the person was told we have a similar car and will confirm it within 2 hours.
2. Check the named car is still right for them (or find a real car of the same kind and price that is free for those dates), and make a **New quote** for it.
3. Call or email the person with the car and the price, then mark the task done.

> Tip: Reply within the first reply target, as for any request. Never offer the example car itself: it does not exist.

## A request from a vehicle page

Every make, model, year and trim page (carmacars.ca/cars/toyota/rav4/2023/xle, for example) has Request it, for the exact car the person wants.

1. The request arrives as an enquiry with the car named in the message ("About the car: 2023 Toyota RAV4 XLE") and an Enquiry task in To do.
2. If we have that car, or one close to it, free for their dates, make a **New quote** for it. If not, suggest the nearest car of the same kind and price.
3. Reply by email or phone, then mark the task done.

> Tip: The pages say only what the data says: EPA fuel use, the Canadian trims and our own cars. Never promise equipment the page does not list.

## A buyer lead from a /buy page

Every vehicle page has a for-sale twin (carmacars.ca/buy/toyota/rav4/2023/xle) with "Find me this car", and twins for financing, detailing and body shop work with their own request: a name, an email or phone, and when.

1. The lead is in **Buyer leads** (customer service: **Owners and enquiries**), Buyer leads (kind buyer, finance, detailing or body shop), with the car and what they asked, and a To do line for Sales: A buyer asked us to find a car, Someone asked about financing or leasing a car, A detailing request, or A body shop request.
2. If one of our cars of that kind is for sale (an Admin flags it with its price), offer it. If not, offer to rent them the car for a week first, and say what we can find. We do not lend or lease: on a financing question, say so and offer the rental. For detailing or body shop work, give a time and a price, and always offer a rental while their car is in (an insurance replacement rental when it is a claim). For mechanical work (a "Mechanical work to arrange" task: an oil change, brakes, tires, a tow and the like), CarmaCars does not do the work: book it with a trusted shop or recommend one, never promise the shop''s price or time, and offer a rental while their car is in.
3. Press **Take it**, then **Update** as you go: contacted, qualified, converted or closed with the reason.

> Tip: We mostly rent cars. Never say a car is for sale unless an Admin flagged it; the page shows it with its price when one is.

## Send an offer to a caller

Open **Send an offer** (or **Send an offer** beside a car in Find a car). No request needed: one screen, and the renter has the link.

1. Find the customer by name, phone or email, or press **Add a new customer**: full legal name, mobile, email and date of birth. Already on file with that email or phone? Use them: never a second record.
2. Choose the car (by car code, plate or name; each says Free or Not free), the dates and the places.
3. The price: the rate sheet, a total or a rate per day, with the reason for a price you type. The deposit, discounts and fees are set by an Admin; customer service sets the Protection Plan price. Amounts I type, at the top of the price: Before tax, or After tax (HST included) to type what the renter pays, worked back to before tax for you. Or type the Total the renter pays (after tax): under the price, the short notice fee goes first, then (where you may change fees) the young driver fee and the Protection Plan, and the rental charge last.
4. How the rental and the deposit are paid (card online, e-Transfer, cash, platform payout, the insurer; deposit by card hold, cash or e-Transfer), who found this client, the message, how long it is open (48 hours at most) and Email, Text or both.
5. Check the offer as the renter will see it on the right, then press **Send the offer**.

> Tip: An offer that is out is changed in place: **More actions** > **Edit the offer**, change it, then **Send the update** or **Save without sending**. No need to withdraw it first.

## New quote for a caller

1. Open **New quote**. Choose the Car, the Pickup (any time from now on) and Return.
2. Choose how the lead came in, then the caller''s Full legal name, Email, Mobile and Date of birth.
3. Set the Licence class and Damage cover, and note places, extras and what they asked.
4. Press **Create the request**. It opens like any request; send the offer from there.

![](/guides/img/va-cs-05-new-quote-desktop-4e386b1c.jpg "desktop; size: 1220 1260; address: carmacars.ca/va/quotes/new; pins: 1 72.1 15.6, 2 72.1 41.7, 3 72.1 72.7, 4 63.9 85.5")

## Edit a booking, a fee or the renter

A booking that is confirmed, on trip or returned is edited directly; the renter''s details are corrected from the booking.

1. Press **Edit** at the top of the booking (or **Extend** for a new return only): the return (extend or shorten), the car, the rental charge, each fee, the kilometres and the note. Press **Show the effect**: the dates, rental, total and deposit before and after show, nothing saved yet. Tick **Email the renter what changed**, or leave it off for a silent correction, then **Save the changes**. **Deposit** at the top opens the deposit on the Money tab.
2. Money tab, Fees, **Change or add a fee**: a fee forgotten (the young driver fee shows its price for the dates) or a charge of its own.
3. What is open shows at once: **Email a pay link** or **Text a pay link** for exactly that amount, or record cash or an e-Transfer (Rental charges, Collect (the amount) rental, **Cash, e-Transfer or another way (record it)**).
4. **Edit renter**: a wrong email, phone, name, licence or address. A new email is their sign-in at once.
5. The same renter twice? Under the renter, Possible duplicates: **Merge into this record** moves everything of the other record here.

> Good to know: Each edit is recorded with your name, the time, the reason and the before and after.

## Restore an earlier version

1. Changed a confirmed booking and need it back as it was? Overview, the folded **Edit the booking** section, **Versions of this booking**: press **Restore this version** on the one to go back to.
2. The preview shows the new dates, car, rental charge and total, and what the renter would owe or be owed. Nothing changes yet.
3. Type why and press **Restore version** with its number: the dates, the car, the rental charge and the fees go back exactly. Payments are not touched; a difference is a balance or a credit, as with any edit.

> Good to know: Customer service and Sales can restore while Program settings let staff change bookings, with the same checks as Edit (the car must be free).

## Renter messages and Find a renter

1. **Renter messages** lists the latest messages with their booking. Open the booking to reply, then press **Send**.
2. **Find a renter**: search by name, email, phone or booking number.
3. To open a renter''s private details, press **Open with a reason**. The reason is kept in the access log.

![](/guides/img/va-cs-06-messages-desktop-3441fa91.jpg "desktop; size: 1440 260; address: carmacars.ca/va/messages; pins: 1 32.6 48.5")

## Add a car for an owner

Open **Owners** > **Add a car for an owner** (fleet: under Cars). You enter everything for the owner; they never fill in the application.

1. The owner: find them by name, email or phone, or choose New owner and enter the name, email, phone and address.
2. The car: type the VIN. The car is looked up at once and shown in one line with the year, make, model, trim and details (Edit if something is wrong). No VIN at hand: add it by its plate and choose the year, make and model. Tap the colour and check the class. Upload the ownership permit, the insurance slip and the lender''s information if you have them. Photos are optional.
3. Terms and first invoice: what was agreed with the owner, to the cent. An Admin checks them before anything is sent.
4. Who sourced the owner: Entered for CarmaCars, or I sourced this owner. The owner signs in the owner portal after one email (no paper signature).
5. Press **Add the car and send to an Admin**. The application waits in the Admin''s Applications, marked Entered by staff with your name. When the Admin approves, the owner gets one email to review and sign.

> Good to know: A fleet supplier (a corporation leasing its cars to CarmaCars): choose New owner, **A corporation**, then Route **Fleet supplier: leases the cars to CarmaCars**. The default lease terms are set at once. For the car, enter the VIN, the plate and the ownership copy, choose its tier, **Regular** or **Troubled** (it is set once), and who it is registered to now (for a car moving in or bought, the name and address on the ownership and the date). Its ServiceOntario forms are filled in at once. No terms, no invoices and no paper signing: the supplier signs in the owner portal. The car goes on the lease when an Admin approves it.

## Owners: the checklist, the photos and the forms (release 34)

Open **Owners** (customer service and fleet), then an owner. Search finds any owner by name, email, plate or VIN.

1. The **Onboarding checklist**: per car, each step done, to do (and who it waits on), blocked (and why) or not needed, with the one button to press.
2. **Onboarding photos**: **Replace** or **Remove** (with a reason) a wrong ownership permit, insurance slip or lender''s letter, or **Approve** or mark it **Not accepted** (the owner reads why). A replaced photo is checked again.
3. **Government forms**: each ServiceOntario form the car needs, made by themselves, with its status, the date it was made and its download.
4. **Add cars from a list of VINs** for the owner: paste or upload, **Preview**, **Add**.

## Owner forms (Forms C and D)

1. Open **Owner forms**. Each row is a scan an owner uploaded before November 2026 (Forms C and D are signed on screen since then), with the witnesses and the status.
2. Press Open to read the scan. Check every page is there and signed, with each witness''s signature and name.
3. Press **Approve**, or **Send back** with What to fix (the owner reads this).

![](/guides/img/va-cs-08-owner-forms-desktop-eceaee0b.jpg "desktop; size: 1440 300; address: carmacars.ca/va/owner-forms; pins: 2 68.6 36.7, 3 76.7 36.7")

## Rental agreements are signed online only

A rental agreement, or a booking change, is signed by the renter in their portal or on the phone at the handover (the e-signature). A copy signed on paper is not accepted or recorded: send the renter the link again from the booking. One recorded before November 2026 stays readable under Signed on paper.

## Signatures on the spot, or by link

A renter or an additional driver who has not signed yet.

1. On the booking, press **Sign now on this device**. Confirm the name and that you saw the original licence, then **Hand the device to** the signer.
2. Or press **Email the signing link** or **Text the signing link**: they sign on their own phone.
3. The licence comes first: the renter uploads it from the request, and the offer cannot be accepted without it.

## The booking''s rental agreements

The Rental agreements card keeps both agreements in step with the booking.

1. Any change after signing makes a new version by itself. A change to the dates, the price, the car, the drivers or the coverage waits for the renter''s signature: they get the link by email and text, and the card says "Agreement v3 waiting for signature".
2. **Resend the signing links**, or press the button with their first name beside it to have them sign on your device.
3. Fields still blank (a licence expiry, an insurer''s policy number) are listed: type them and press **Save the missing fields**. Check-in stops on a field a claim needs until it is filled or an Admin overrides.
4. Every signature: a code to the signer''s phone or email, the key terms initialled, three consents, a drawn signature.

## Check renter documents

The renter''s licence photos, selfie and proof of coverage, before the handover.

1. Open the task "identity documents or coverage proof to review", or open the booking: **Review** shows the documents of any booking being arranged or under way, with no task needed.
2. Every licence image, selfie and proof of coverage of the booking is on one screen, with what to check written once above them: the selfie matches, no alteration, the coverage is active to the return date.
3. Under each driver, the licence reader lists what it read (from the back''s barcode, else the photo) and one line per check, Pass or Flag: photos sharp and whole, valid to the return, class accepted, old enough at pickup, name and date of birth match the driver, the Ontario number, front and back the same licence, and the main driver''s Ontario licence. Look closely at each Flag.
4. One is wrong? Open **Reject this one** under it, type the reason the renter reads and press **Reject**.
5. Then press **Approve all**: everything still waiting is approved at once (the Protection Plan too). A document the system refuses is named with the reason; the rest are approved.
6. Need to look again at a document already decided, or at a page of the proof of coverage? Press **View** beside it: it opens for one minute and the view is logged. After the 90-day removal it reads **Removed on** and the date.

> Good to know: The name on the card (release 48). Names are compared the way people write them: a middle name, an initial, a shorter first name, accents, order and hyphens do not matter. A card that still differs never blocks the booking: you get the To do **Check the name on the card**. Check the card and the licence, then press **Accept this card** in the coverage part and write a short reason (it goes in the booking history), or contact the renter. A typed signature whose name differs comes as **Check a typed signature**: check the licence and correct the name if needed. An Admin can turn the card rule off in Program settings, **Card in the renter''s name**.

> Tip: Each opening is logged. An Admin can do the same from Admin > To do. Field staff review the licence images (not the coverage) of bookings on their own jobs in the next 7 days from their My jobs: the booking history says the role, field.

> Good to know: Main driver: Ontario licence needed. When the main driver''s licence is from elsewhere, they are moved to additional driver (their photos and checks stay; you still review them) and pickup is blocked until a driver with an Ontario licence is the main driver. The renter adds one from their booking. Only an Admin can undo the swap or let it go with a reason.


**Approve all (n)** counts only what it can approve right now (release 48). A proof of coverage that is missing a page is not counted: under Coverage it says **Waiting for the renter** and names the page (their pink slip, or the OPCF 27 endorsement page of their policy), and each page sent is labelled. The renter''s checklist asks for exactly that page, with an example picture, so there is nothing to chase by hand. The Protection Plan is counted once the booking is paid.
## Which credit cards include rental car coverage?

Renters ask this often. **Renters** > **Card coverage** (every function has it under Rentals or Bookings) is your quick reference: what to say, what to check, and the list.

1. Send the renter `carmacars.ca/credit-card-rental-coverage`: each card''s car value limit (MSRP), longest rental, key exclusions, its official guide and the day we last checked it.
2. Ask which car they want. Most Canadian cards stop at a car priced $65,000 or $85,000, and many luxury models are priced higher. Give them the car''s model year and trim so they can check.
3. Never tell a renter they are covered. Their card''s issuer decides that: ask them to call the number on the back of their card about this car and these dates. CarmaCars does not decide claims.
4. Over the limit, an excluded make, a debit card or a longer rental than the card allows: offer OPCF 27 on their own auto policy or the CarmaCars Protection Plan.

> Tip: A card marked Unverified came from a published summary, not the issuer''s guide. Something wrong or out of date in the list? Tell an Admin: they correct it in Settings > Card coverage.

## Review requests

Renters are asked for a review by email and text after each trip. **Renters** > **Review requests** shows the ones on hold and the Google reviews to match.

1. On hold: the booking has a charge that is not settled or waived yet (late return, kilometres, fuel, cleaning, smoking, damage, tolls) or an open incident. It leaves the list by itself once the charges are settled or waived.
2. The renter should be asked now anyway? Press **Send anyway**. Should never be asked? Press **Do not ask**.
3. Google reviews: a possible match to a renter shows "possible match". Press **Confirm** if it is them, **Not this renter** if not, or **Match to a booking** with the booking number.
4. A review that came another way (Turo, a text, a call, email): press **Add a customer review** and type the customer''s first name and last initial, the source, the date received, the rating and their words exactly as received, with a screenshot if you have one. It shows on the site with its source. Never write or change a review for a customer.
5. On a booking, the card Review requests has **Ask for a review** (for example after a call that went well) and **Mark reviewed** when the renter says they already left one.

> Tip: Never offer anything for a review and never ask only happy renters: everyone gets the same message and the same Google link.

## A change to a confirmed booking

On a booking''s Changes tab you can propose new dates, times or another car, as an Admin does: set the change, write the reason, press **Preview the price**, then **Send to the renter**. The renter has 48 hours to accept and sign the amendment. You also send a new signing link to an additional driver from the booking screen.

## A late return

A booking past its return time shows the late return panel. The renter can still extend in their booking while they have the car: the extension counts from the original return time, it is approved at once when the car is free, and paying it stops the late notices. Point them to **Extend** first. Otherwise work it in order:

| Button | When |
| --- | --- |
| **Log a call** | Record each call to the renter and what they said. |
| **Send T13** | The first late notice email. |
| **Send T14 (final notice)** | The final notice. |
| **Request disable** | Ask an Admin to approve disabling the car. |
| **Open an incident** | When the car is not coming back as planned. |

## Booked when the renter accepts (release 28)

A renter who approves the offer has booked the car, even before paying: the booking shows **Booked, payment due** and holds the car everywhere. Collect the payment before the pickup (a **Booked, payment due** To do comes 48 hours before). When you send an offer, the renter''s view is right under **Send the offer**.

## When a check stops the pickup or the return (release 33)
On the booking page, **What stops the pickup now** (or the return) lists each check that stops it, in plain words. When the trip must go ahead anyway, press **Ask an Admin to override the pickup** (or the return), give the actual time, the km and fuel if you know them, and why. An Admin gets an alert and approves in one tap; the pickup (or the return) is then recorded with the time you entered, and the booking''s history says who asked and who approved. You can cancel your request while it waits. A trip that happened and was never recorded: **Ask to record a past trip** with both times; once an Admin approves, the booking lands in Returned so the deposit can be settled.

## Book it now (release 33)
When you send an offer, tick **Book it now (no renter approval)** when the renter has already agreed. The offer goes out and an Admin approves it in one tap: the booking then waits for payment, the car is held, and the renter gets one link to sign and pay. You can also have them sign and pay with you: open the booking, **Sign now on this device**, then take the card on this device.
Already sent the offer? Ask the assistant: "Book the offer of CC-10482 now, the customer agreed by phone". It shows a card; **Confirm** sends the same request to an Admin, who approves in one tap.

## Change protection (release 41)

On the booking page, the **Protection** card at the top has one button: **Change protection**.

1. Pick the option. Each shows the price difference, the deposit and what the renter provides. Credit card coverage needs the renter''s card from the coverage list (one that covers this car) and their confirmation that they pay with it; OPCF 27 needs their confirmation that they upload their policy. If the rule says no, ask an Admin: only an Admin can override, with a reason.
2. Write the reason (required; the renter reads it) and press **Change protection**. The price changes at once: more to pay is a balance to collect on the Money tab, nothing is charged by itself. An offer is sent again; a confirmed booking gets one email and the amended agreement.

Switching a booking to the Protection Plan (**Change protection**) uses the car''s own plan price, the same amount the window quotes.

When a renter asks to leave the Protection Plan, the card shows their proof: **Approve**, or **Decline** with a note. Sales changes requests and offers only.

## Unanswered

**Customer service** > **Customers** > **Unanswered**: every customer text with no reply and every missed call not called back, oldest first. Reply or call back from the row; **Mark answered** when it was answered another way. After 15 minutes the team is alerted. Check WhatsApp by hand each morning.

## The request as sent and every offer (release 35)

On a request or a booking, **Original request, as the renter sent it** shows the car, dates, places, coverage, add-ons, note and the price the renter saw, exactly as sent; staff changes never touch it. **Offer history** lists every offer version, newest first: its status, who sent it and when, the car and dates, the message, how the total moved, and the price breakdown.

1. To go back to an old version, press **Revert to this offer** on it. Its car, dates, price, deposit, discount and fees load into the review as a new offer, highlighted.
2. Check the price, then send it in step 3. Nothing changes until you send.

The **Coverage** line at the top says what the renter chose (own insurance OPCF 27, credit card, Protection Plan) and its proof: not sent yet, waiting for review, confirmed, or rejected with the reason.

## Send an offer in three steps (release 35)

1. **Car and dates**: the renter, the dates, the car and where they pick it up and return it.
2. **Price**: filled in from the rate sheet with the checkout''s fees and discounts. Change it only if you agreed another price.
3. **Review and send**: what changed, the message and how the link goes.

Rarely used options (billing an insurer, how it is paid, the calendar) are under **More options**. Send waits while the price is being worked out again after a date change, and one tap sends once.

## Book instantly or Request to book (release 50)

Renters choose on the car page and in the booking form. **Request to book** lands in your requests as always. A request with the chip **Asked to book instantly** is a Gold renter (a complete profile and a verified ID make a renter Gold at once) whose instant booking could not go through (the reason shows on hover): answer it first, with a pay link or an offer.

## The owner''s own trip, instant bookings and Book it now (release 35)

- **Owner booking ($0)**: the owner booked their own car. There is nothing to price or send; get the car ready.
- **Instant (repeat renter)**: a Gold renter or above (Rewards) with a verified licence and nothing owing booked an available car at once and went straight to sign and pay. A renter with a complete profile (legal name, date of birth, home address, mobile) and a verified ID is Gold at once, whatever their points. An Admin can take a renter''s instant booking away from the booking page.
- **Any car, any time**: a Platinum renter''s request on taken dates is a priority request. Fleet answers within 4 hours: confirm, offer an equivalent car or an upgrade, or decline with a reason. Never cancel or move another renter''s booking for it.
- **Book it now** pressed by staff waits for an Admin''s one-tap approval.

## Emergency contact, files and rideshare documents (release 35)

The booking shows the renter''s **Emergency contact** when they gave one: call them when the renter cannot be reached. The **Documents** tab of the booking has **Photos and files**: what the renter added (insurance slip or policy, receipts, tickets, tolls, damage photos) next to the check-in and check-out photos, labelled by stage. You see who added each file and when, and every view is logged. A receipt with an amount raises an Admin To do, a ticket or toll a Finance To do, anything else a customer service To do; pick **Attach to** to tie a file to the toll, claim or cost line it belongs to. You can remove a file. Rideshare and delivery driving are welcome (rental agreement, section 10.3): never tell a renter it is not allowed. When a renter makes **rideshare documents** (Uber, Lyft, DoorDash and others), you get an alert and the booking shows the letters they made.

## Automatic answers (release 36)

Common questions by text, email, WhatsApp, Facebook and Instagram are answered by themselves from the FAQ. **Renter messages** > **Automatic answers** shows what was answered and what was left for a person. A question the FAQ does not answer stays for you: texts in Messages, emails and Meta messages as a To do, **Answer** and the question. Once you text someone, no automatic answer goes to them for 2 hours.

## The card the renter picked, and the two OPCF 27 pages (release 35)

On **Review documents** for a booking:

1. **Option 2**: **Card picked** names the card the renter chose from the list (or typed when it was not listed), and **Card check** says whether it covers this car: *Covers this car*, *Check it* (a card not on the list, a card whose coverage or value limit we do not know, or a car with no value on file) or *Does NOT cover this car* with the reason. **Approve** is refused while the card does not cover the car.
2. **Option 1**: each page says what it is: **pink slip** or **OPCF 27 endorsement page**. **Approve** is refused until both are in. **Reject** needs the reason the renter sees.
3. A renter on OPCF 27 cannot pay until both pages are uploaded, so you see them before the booking is confirmed.

> Tip: Uploading a renter''s insurance yourself? In **Upload a document**, choose **Which page**: Pink slip or OPCF 27 endorsement page.

## Calls, auto-replies and coverage (releases 35 and 36)

- Calls from the Call button are recorded; the transcript, summary and Play recording are on the renter''s, lead''s and booking''s history. Quo calls show their transcript and summary there too.
- Automatic answers reply to common questions on every channel from our FAQ. A question they cannot answer becomes your To do: answer it yourself.
- Card coverage: the renter picks their card and the page checks it against the car. Approve OPCF 27 only with both the pink slip and the endorsement page.
- Rideshare and delivery work is allowed with the documents the renter makes on their booking; the secondary contact is on the booking.
- The mid-trip message asks the renter how the trip is going; a problem reported becomes your To do.

## Calls first, texts after (release 37)

Your main priority is always to be on the phone with people.

1. Answer a ringing call before anything else, and return a missed call at once.
2. **Call before you text.** On a lead, a renter or a booking, **Call** is the first button and **Text** the second.
3. A text is a follow-up: after a call attempt (no answer, a voicemail left), or when the person asked for a text.
4. On your To do and on **Unanswered**, missed calls and call-backs are listed above unanswered texts.

## A lead you handle on a call (release 37)

When you answer or place a call with a lead, add a note on it, or create it from a call, the lead is yours for a limited time (15 minutes, as a Sales claim; an Admin can change it in **Settings** > **Sales**). Every call you handle adds the time again.

- Sales see **Being handled by** your first name and your function with the time, on the lead and in every list. They cannot claim it, call, text or email it, or set an outcome meanwhile, and **Next lead** skips it.
- Another customer service or Fleet person can still work it; their call or note takes the hold over.
- When it ends, the lead goes back to the salesperson who had a claim on it or who brought it, else to the open list. An Admin can **Release hold** earlier.
- A booking made from the lead is credited as always: customer service and Fleet get no sales commission for it.
- Nobody who has not finished onboarding holds a lead.

## The person behind the lead (release 40)

On **Leads**, press **The person** on a card, or open the lead, to see the whole person: contact, account and licence verified (yes or no), bookings and balances, deposit, requests and offers, earlier leads, messages, calls and texts, notes, reviews, incidents, who has handled them, and the **Signals** timeline of everything they did with us. Outside the renter''s window you see it in full while you hold the lead on a call; otherwise you see the contact and account.

## Check-in and check-out on one screen (release 42)

**Start the check-in (pickup)** and **Start the check-out (return)** on the booking, and **Check in** or **Check out** on the To do list, open the same screen field staff use, made for a phone held in one hand:

1. Every part is on one page in the order you do it, with a green tick once it is complete: the ready check, the renter, licence and card (one tap each), the odometer, fuel and keys, the photos, damage, the tracker, then the signatures.
2. What is known is filled in: the odometer and fuel from the Tracker when it reported in the last 30 minutes (else from the car''s last report), the keys, and Standard for the cleanliness of a return. Check each against the car and change what differs.
3. Photos are one tap each: **Take this photo** always shows the next angle.
4. What is optional is folded away: new damage, a note, belongings, a renter who is not there or will not sign.
5. The button at the bottom says what is still needed (for example "Next: Odometer") and takes you to it. When everything is in, press **Hand over the keys** or **Complete the return**.

Nothing was dropped: the condition report still needs every photo, the readings and the signatures, and the database refuses a handover with anything missing. Leave the page and come back: your answers and photos are still there.

**Check in with photos already taken (from the gallery)** is still under the button, for a car that was photographed earlier.

## A late return is a choice (release 42)

A car that comes back after the grace period is never charged by itself. The booking shows **Late return** with how late the car was and five choices, each with what it costs:

1. **Charge as an extension**: every started day late at the booking''s daily rate, as an extension would have cost.
2. **Charge extra days**: you choose the days, from 1 up to the started days, at the daily rate.
3. **Charge the late return fee**: the fee of the rental terms (whole days at the daily rate, the started hours after them at the hourly fee, capped a day).
4. **Charge a custom amount**: type the amount before tax and what it is for. The renter sees the reason.
5. **Waive it**: no charge, with the reason.

Press **Save the late return charge**. The charge goes on the return statement and is taken as every return charge is: from the deposit, then the card on file, then a pay link. The renter gets a message on the booking that says what was chosen, and the booking history keeps who chose and why.

Until someone chooses, nothing is charged for the late return and Fleet has the To do "Late return: choose the charge". Field staff can choose on the return screen as they complete the return.

> Good to know: A custom amount above your single limit, and a waiver by anyone other than an Admin, Finance or Fleet, waits for an Admin: they get the To do "Late return: approve the charge" and press **Approve as asked**, or choose another way. Only an Admin changes a late return that is already decided, and not once it is on a statement or paid.

## Long-term rentals paid weekly

A renter who pays week by week keeps the car until they give notice. On the booking''s **Long-term, paid weekly** card, **Turn on** (customer service, finance and fleet). Each week, **Record a payment** for the rental: the amount is the next week''s price and the return moves 7 days. 48 hours before the return with the week unpaid, the renter gets the pay link and an Admin a To do. When the renter gives notice, **End rental on** with the last day.

## Where a lead came from, and duplicates (release 48)

On **Leads**, each card says where the person came from (ChatGPT, Google search and its terms, an ad, direct) and the first page they opened. A person who wrote twice is one lead: a new form joins their open lead by itself, and "possible duplicate: merge" on a card opens the lead with **Merge** and **Different person**. The steps are in the Sales chapter, "Where a lead came from" and "Duplicate leads".

## Check-in visits (release 50)

Renters on long rentals get a reminder to bring the car in for a free monthly check-in visit, and pick a time in their portal (at the office or by request). You see the same queue as Fleet under **Renters** > **Check-in visits**: answer questions, book a time for a renter who calls (**Book a time for the renter**), and switch visits off for a booking on its booking page if the renter asks. Never tell a renter it is required or that it costs anything.


## Ownership documents in bulk

**Customer service** or **Fleet** > **Cars** > **Ownership documents**

1. Press **Choose the files** and pick every permit photo or PDF at once.
2. Each file is read for its VIN and plate and filed on the car with that VIN. A file whose plate matches a car but whose VIN does not waits below with that car chosen: check it and press **File it on this car**. The owner sees it in their portal under Documents and gets an email.
3. A file that matched no car waits under Waiting for a car: open the file, choose the car and press **File it on this car**, or set it aside with the reason. Fleet has a To do while any file waits.

## Insurance replacement requests from the website

A renter who had an accident can choose **Insurance replacement: I had an accident** when booking. They see no price. Customer service gets the To do **Insurance replacement request: call the insurer**. Call the insurer or adjuster to confirm the claim and the authorized rate, then use **Switch to insurance replacement** on the request: the form starts with the insurer, claim number, adjuster and at fault the renter typed. Never send the renter a price for it.', 'Customer service', 'Requests and offers, new quotes, renter messages, find a renter, owner forms, late returns.',
  'You answer requests with offers, quote callers, reply to renters, look renters up, and review owner forms. You are often the renter''s first person. There is no commission for customer service, but your help is credited on the booking (Helped by) and on your scorecard.

Your rail: Queue, Today, Requests, New quote, Renter messages, Find a renter, Calendar, Listings, Similar cars, Owners and enquiries, Owner forms and Scorecard.

## Answer a request

1. Open **Requests and offers**: one queue (the numbers at the top are filters; **Active** always shows everything), the most urgent first, with how long each renter has waited, the countdown to the 2 hours the site promises, the car''s photo, the renter with **Call** and **Text**, the licence and one button (**Send offer**, **Follow up** or **Open**). Filter by Active, New, Asked the renter, Changes asked, Offer out, Not paid or Expired; an expired offer moves to Expired after 48 hours.
2. Waiting shows how long the renter has waited. Open the booking number.

![](/guides/img/va-cs-03-requests-desktop-b3c66d25.jpg "desktop; size: 1440 640; address: carmacars.ca/va/requests; pins: 1 27.1 17.5, 2 52.8 32.8")

3. On the Review tab, check the request: the car is free, the renter, the places. The offer is already filled in from the request and the rate sheet.
4. Only if something must change: open Change the car, dates, price or extras (only if needed), change it, then **Save without sending** (or **Send the offer** when it is ready).
5. Add a message and press **Send the offer**. Within your limit you can also use **Approve (within my limit)** or **Approve and send the pay link**.
6. Can''t do it? **Decline** with Reason and any alternative. Need to know more? **Ask the renter**.

![](/guides/img/va-cs-04-booking-review-desktop-52c68a73.jpg "desktop; size: 1440 1000; address: carmacars.ca/va/bookings/CC-10069?tab=review; pins: 3 69.4 24.0, 4 95.8 98.0")

> Watch out: Never trust only what a renter says about dates, prices, payments or promises. Before you confirm or change one, check the booking or offer, the agreement, the payments and our own messages and calls. If our records do not show it, say what they show and ask an Admin. The agents follow the same rule.

> Tip: Reply within 5 minutes: send the offer, or ask the renter what you need. That is the "First reply in opening hours" measure on your scorecard. Requests waiting longer show in red.

Opening a request takes it for you: the others see "Being answered by" your name and cannot answer it until you send, decline or leave (20 minutes, renewed while you work). One someone else holds shows who, with the buttons off; it opens to you when their claim runs out, or ask an Admin to take it over. Sales: a request from the website shows "Opens to you at" a time for its first 15 minutes, and a To do task says when it opens; after that whoever opens it first answers it, customer service included.

## An enquiry on an example car

Some cars on the site are marked "Example car": samples that show the kind of cars we rent. A request on one is an enquiry, never a booking.

1. The task Suggest a similar real car comes to To do with the enquiry number (EQ-1001 and up), the car asked for, the dates and the contact. When a real car was free for those dates, the task names it after **Free:** (the same make and model first, else the same class and body at a similar price), and the person was told we have a similar car and will confirm it within 2 hours.
2. Check the named car is still right for them (or find a real car of the same kind and price that is free for those dates), and make a **New quote** for it.
3. Call or email the person with the car and the price, then mark the task done.

> Tip: Reply within the first reply target, as for any request. Never offer the example car itself: it does not exist.

## A request from a vehicle page

Every make, model, year and trim page (carmacars.ca/cars/toyota/rav4/2023/xle, for example) has Request it, for the exact car the person wants.

1. The request arrives as an enquiry with the car named in the message ("About the car: 2023 Toyota RAV4 XLE") and an Enquiry task in To do.
2. If we have that car, or one close to it, free for their dates, make a **New quote** for it. If not, suggest the nearest car of the same kind and price.
3. Reply by email or phone, then mark the task done.

> Tip: The pages say only what the data says: EPA fuel use, the Canadian trims and our own cars. Never promise equipment the page does not list.

## A buyer lead from a /buy page

Every vehicle page has a for-sale twin (carmacars.ca/buy/toyota/rav4/2023/xle) with "Find me this car", and twins for financing, detailing and body shop work with their own request: a name, an email or phone, and when.

1. The lead is in **Buyer leads** (customer service: **Owners and enquiries**), Buyer leads (kind buyer, finance, detailing or body shop), with the car and what they asked, and a To do line for Sales: A buyer asked us to find a car, Someone asked about financing or leasing a car, A detailing request, or A body shop request.
2. If one of our cars of that kind is for sale (an Admin flags it with its price), offer it. If not, offer to rent them the car for a week first, and say what we can find. We do not lend or lease: on a financing question, say so and offer the rental. For detailing or body shop work, give a time and a price, and always offer a rental while their car is in (an insurance replacement rental when it is a claim). For mechanical work (a "Mechanical work to arrange" task: an oil change, brakes, tires, a tow and the like), CarmaCars does not do the work: book it with a trusted shop or recommend one, never promise the shop''s price or time, and offer a rental while their car is in.
3. Press **Take it**, then **Update** as you go: contacted, qualified, converted or closed with the reason.

> Tip: We mostly rent cars. Never say a car is for sale unless an Admin flagged it; the page shows it with its price when one is.

## Send an offer to a caller

Open **Send an offer** (or **Send an offer** beside a car in Find a car). No request needed: one screen, and the renter has the link.

1. Find the customer by name, phone or email, or press **Add a new customer**: full legal name, mobile, email and date of birth. Already on file with that email or phone? Use them: never a second record.
2. Choose the car (by car code, plate or name; each says Free or Not free), the dates and the places.
3. The price: the rate sheet, a total or a rate per day, with the reason for a price you type. The deposit, discounts and fees are set by an Admin; customer service sets the Protection Plan price. Amounts I type, at the top of the price: Before tax, or After tax (HST included) to type what the renter pays, worked back to before tax for you. Or type the Total the renter pays (after tax): under the price, the short notice fee goes first, then (where you may change fees) the young driver fee and the Protection Plan, and the rental charge last.
4. How the rental and the deposit are paid (card online, e-Transfer, cash, platform payout, the insurer; deposit by card hold, cash or e-Transfer), who found this client, the message, how long it is open (48 hours at most) and Email, Text or both.
5. Check the offer as the renter will see it on the right, then press **Send the offer**.

> Tip: An offer that is out is changed in place: **More actions** > **Edit the offer**, change it, then **Send the update** or **Save without sending**. No need to withdraw it first.

## New quote for a caller

1. Open **New quote**. Choose the Car, the Pickup (any time from now on) and Return.
2. Choose how the lead came in, then the caller''s Full legal name, Email, Mobile and Date of birth.
3. Set the Licence class and Damage cover, and note places, extras and what they asked.
4. Press **Create the request**. It opens like any request; send the offer from there.

![](/guides/img/va-cs-05-new-quote-desktop-4e386b1c.jpg "desktop; size: 1220 1260; address: carmacars.ca/va/quotes/new; pins: 1 72.1 15.6, 2 72.1 41.7, 3 72.1 72.7, 4 63.9 85.5")

## Edit a booking, a fee or the renter

A booking that is confirmed, on trip or returned is edited directly; the renter''s details are corrected from the booking.

1. Press **Edit** at the top of the booking (or **Extend** for a new return only): the return (extend or shorten), the car, the rental charge, each fee, the kilometres and the note. Press **Show the effect**: the dates, rental, total and deposit before and after show, nothing saved yet. Tick **Email the renter what changed**, or leave it off for a silent correction, then **Save the changes**. **Deposit** at the top opens the deposit on the Money tab.
2. Money tab, Fees, **Change or add a fee**: a fee forgotten (the young driver fee shows its price for the dates) or a charge of its own.
3. What is open shows at once: **Email a pay link** or **Text a pay link** for exactly that amount, or record cash or an e-Transfer (Rental charges, Collect (the amount) rental, **Cash, e-Transfer or another way (record it)**).
4. **Edit renter**: a wrong email, phone, name, licence or address. A new email is their sign-in at once.
5. The same renter twice? Under the renter, Possible duplicates: **Merge into this record** moves everything of the other record here.

> Good to know: Each edit is recorded with your name, the time, the reason and the before and after.

## Restore an earlier version

1. Changed a confirmed booking and need it back as it was? Overview, the folded **Edit the booking** section, **Versions of this booking**: press **Restore this version** on the one to go back to.
2. The preview shows the new dates, car, rental charge and total, and what the renter would owe or be owed. Nothing changes yet.
3. Type why and press **Restore version** with its number: the dates, the car, the rental charge and the fees go back exactly. Payments are not touched; a difference is a balance or a credit, as with any edit.

> Good to know: Customer service and Sales can restore while Program settings let staff change bookings, with the same checks as Edit (the car must be free).

## Renter messages and Find a renter

1. **Renter messages** lists the latest messages with their booking. Open the booking to reply, then press **Send**.
2. **Find a renter**: search by name, email, phone or booking number.
3. To open a renter''s private details, press **Open with a reason**. The reason is kept in the access log.

![](/guides/img/va-cs-06-messages-desktop-3441fa91.jpg "desktop; size: 1440 260; address: carmacars.ca/va/messages; pins: 1 32.6 48.5")

## Add a car for an owner

Open **Owners** > **Add a car for an owner** (fleet: under Cars). You enter everything for the owner; they never fill in the application.

1. The owner: find them by name, email or phone, or choose New owner and enter the name, email, phone and address.
2. The car: type the VIN. The car is looked up at once and shown in one line with the year, make, model, trim and details (Edit if something is wrong). No VIN at hand: add it by its plate and choose the year, make and model. Tap the colour and check the class. Upload the ownership permit, the insurance slip and the lender''s information if you have them. Photos are optional.
3. Terms and first invoice: what was agreed with the owner, to the cent. An Admin checks them before anything is sent.
4. Who sourced the owner: Entered for CarmaCars, or I sourced this owner. The owner signs in the owner portal after one email (no paper signature).
5. Press **Add the car and send to an Admin**. The application waits in the Admin''s Applications, marked Entered by staff with your name. When the Admin approves, the owner gets one email to review and sign.

> Good to know: A fleet supplier (a corporation leasing its cars to CarmaCars): choose New owner, **A corporation**, then Route **Fleet supplier: leases the cars to CarmaCars**. The default lease terms are set at once. For the car, enter the VIN, the plate and the ownership copy, choose its tier, **Regular** or **Troubled** (it is set once), and who it is registered to now (for a car moving in or bought, the name and address on the ownership and the date). Its ServiceOntario forms are filled in at once. No terms, no invoices and no paper signing: the supplier signs in the owner portal. The car goes on the lease when an Admin approves it.

## Owners: the checklist, the photos and the forms (release 34)

Open **Owners** (customer service and fleet), then an owner. Search finds any owner by name, email, plate or VIN.

1. The **Onboarding checklist**: per car, each step done, to do (and who it waits on), blocked (and why) or not needed, with the one button to press.
2. **Onboarding photos**: **Replace** or **Remove** (with a reason) a wrong ownership permit, insurance slip or lender''s letter, or **Approve** or mark it **Not accepted** (the owner reads why). A replaced photo is checked again.
3. **Government forms**: each ServiceOntario form the car needs, made by themselves, with its status, the date it was made and its download.
4. **Add cars from a list of VINs** for the owner: paste or upload, **Preview**, **Add**.

## Owner forms (Forms C and D)

1. Open **Owner forms**. Each row is a scan an owner uploaded before November 2026 (Forms C and D are signed on screen since then), with the witnesses and the status.
2. Press Open to read the scan. Check every page is there and signed, with each witness''s signature and name.
3. Press **Approve**, or **Send back** with What to fix (the owner reads this).

![](/guides/img/va-cs-08-owner-forms-desktop-eceaee0b.jpg "desktop; size: 1440 300; address: carmacars.ca/va/owner-forms; pins: 2 68.6 36.7, 3 76.7 36.7")

## Rental agreements are signed online only

A rental agreement, or a booking change, is signed by the renter in their portal or on the phone at the handover (the e-signature). A copy signed on paper is not accepted or recorded: send the renter the link again from the booking. One recorded before November 2026 stays readable under Signed on paper.

## Signatures on the spot, or by link

A renter or an additional driver who has not signed yet.

1. On the booking, press **Sign now on this device**. Confirm the name and that you saw the original licence, then **Hand the device to** the signer.
2. Or press **Email the signing link** or **Text the signing link**: they sign on their own phone.
3. The licence comes first: the renter uploads it from the request, and the offer cannot be accepted without it.

## The booking''s rental agreements

The Rental agreements card keeps both agreements in step with the booking.

1. Any change after signing makes a new version by itself. A change to the dates, the price, the car, the drivers or the coverage waits for the renter''s signature: they get the link by email and text, and the card says "Agreement v3 waiting for signature".
2. **Resend the signing links**, or press the button with their first name beside it to have them sign on your device.
3. Fields still blank (a licence expiry, an insurer''s policy number) are listed: type them and press **Save the missing fields**. Check-in stops on a field a claim needs until it is filled or an Admin overrides.
4. Every signature: a code to the signer''s phone or email, the key terms initialled, three consents, a drawn signature.

## Check renter documents

The renter''s licence photos, selfie and proof of coverage, before the handover.

> Good to know: The site checks each licence and selfie within minutes, in the name of the customer service agent, and approves the clear ones: every check a Pass and the selfie the same person as the licence photo. The rest wait for you, and the task says why. An ID still waiting 2 hours before the pickup alerts Admins every 10 minutes until someone takes it.

1. Open the task "identity documents or coverage proof to review", or open the booking: **Review** shows the documents of any booking being arranged or under way, with no task needed.
2. Every licence image, selfie and proof of coverage of the booking is on one screen, with what to check written once above them: the selfie matches, no alteration, the coverage is active to the return date.
3. Under each driver, the licence reader lists what it read (from the back''s barcode, else the photo) and one line per check, Pass or Flag: photos sharp and whole, valid to the return, class accepted, old enough at pickup, name and date of birth match the driver, the Ontario number, front and back the same licence, and the main driver''s Ontario licence. Look closely at each Flag.
4. One is wrong? Open **Reject this one** under it, type the reason the renter reads and press **Reject**.
5. Then press **Approve all**: everything still waiting is approved at once (the Protection Plan too). A document the system refuses is named with the reason; the rest are approved.
6. Need to look again at a document already decided, or at a page of the proof of coverage? Press **View** beside it: it opens for one minute and the view is logged. After the 90-day removal it reads **Removed on** and the date.

> Good to know: The name on the card (release 48). Names are compared the way people write them: a middle name, an initial, a shorter first name, accents, order and hyphens do not matter. A card that still differs never blocks the booking: you get the To do **Check the name on the card**. Check the card and the licence, then press **Accept this card** in the coverage part and write a short reason (it goes in the booking history), or contact the renter. A typed signature whose name differs comes as **Check a typed signature**: check the licence and correct the name if needed. An Admin can turn the card rule off in Program settings, **Card in the renter''s name**.

> Tip: Each opening is logged. An Admin can do the same from Admin > To do. Field staff review the licence images (not the coverage) of bookings on their own jobs in the next 7 days from their My jobs: the booking history says the role, field.

> Good to know: Main driver: Ontario licence needed. When the main driver''s licence is from elsewhere, they are moved to additional driver (their photos and checks stay; you still review them) and pickup is blocked until a driver with an Ontario licence is the main driver. The renter adds one from their booking. Only an Admin can undo the swap or let it go with a reason.


**Approve all (n)** counts only what it can approve right now (release 48). A proof of coverage that is missing a page is not counted: under Coverage it says **Waiting for the renter** and names the page (their pink slip, or the OPCF 27 endorsement page of their policy), and each page sent is labelled. The renter''s checklist asks for exactly that page, with an example picture, so there is nothing to chase by hand. The Protection Plan is counted once the booking is paid.
## Which credit cards include rental car coverage?

Renters ask this often. **Renters** > **Card coverage** (every function has it under Rentals or Bookings) is your quick reference: what to say, what to check, and the list.

1. Send the renter `carmacars.ca/credit-card-rental-coverage`: each card''s car value limit (MSRP), longest rental, key exclusions, its official guide and the day we last checked it.
2. Ask which car they want. Most Canadian cards stop at a car priced $65,000 or $85,000, and many luxury models are priced higher. Give them the car''s model year and trim so they can check.
3. Never tell a renter they are covered. Their card''s issuer decides that: ask them to call the number on the back of their card about this car and these dates. CarmaCars does not decide claims.
4. Over the limit, an excluded make, a debit card or a longer rental than the card allows: offer OPCF 27 on their own auto policy or the CarmaCars Protection Plan.

> Tip: A card marked Unverified came from a published summary, not the issuer''s guide. Something wrong or out of date in the list? Tell an Admin: they correct it in Settings > Card coverage.

## Review requests

Renters are asked for a review by email and text after each trip. **Renters** > **Review requests** shows the ones on hold and the Google reviews to match.

1. On hold: the booking has a charge that is not settled or waived yet (late return, kilometres, fuel, cleaning, smoking, damage, tolls) or an open incident. It leaves the list by itself once the charges are settled or waived.
2. The renter should be asked now anyway? Press **Send anyway**. Should never be asked? Press **Do not ask**.
3. Google reviews: a possible match to a renter shows "possible match". Press **Confirm** if it is them, **Not this renter** if not, or **Match to a booking** with the booking number.
4. A review that came another way (Turo, a text, a call, email): press **Add a customer review** and type the customer''s first name and last initial, the source, the date received, the rating and their words exactly as received, with a screenshot if you have one. It shows on the site with its source. Never write or change a review for a customer.
5. On a booking, the card Review requests has **Ask for a review** (for example after a call that went well) and **Mark reviewed** when the renter says they already left one.

> Tip: Never offer anything for a review and never ask only happy renters: everyone gets the same message and the same Google link.

## A change to a confirmed booking

On a booking''s Changes tab you can propose new dates, times or another car, as an Admin does: set the change, write the reason, press **Preview the price**, then **Send to the renter**. The renter has 48 hours to accept and sign the amendment. You also send a new signing link to an additional driver from the booking screen.

## A late return

A booking past its return time shows the late return panel. The renter can still extend in their booking while they have the car: the extension counts from the original return time, it is approved at once when the car is free, and paying it stops the late notices. Point them to **Extend** first. Otherwise work it in order:

| Button | When |
| --- | --- |
| **Log a call** | Record each call to the renter and what they said. |
| **Send T13** | The first late notice email. |
| **Send T14 (final notice)** | The final notice. |
| **Request disable** | Ask an Admin to approve disabling the car. |
| **Open an incident** | When the car is not coming back as planned. |

## Booked when the renter accepts (release 28)

A renter who approves the offer has booked the car, even before paying: the booking shows **Booked, payment due** and holds the car everywhere. Collect the payment before the pickup (a **Booked, payment due** To do comes 48 hours before). When you send an offer, the renter''s view is right under **Send the offer**.

## When a check stops the pickup or the return (release 33)
On the booking page, **What stops the pickup now** (or the return) lists each check that stops it, in plain words. When the trip must go ahead anyway, press **Ask an Admin to override the pickup** (or the return), give the actual time, the km and fuel if you know them, and why. An Admin gets an alert and approves in one tap; the pickup (or the return) is then recorded with the time you entered, and the booking''s history says who asked and who approved. You can cancel your request while it waits. A trip that happened and was never recorded: **Ask to record a past trip** with both times; once an Admin approves, the booking lands in Returned so the deposit can be settled.

## Book it now (release 33)
When you send an offer, tick **Book it now (no renter approval)** when the renter has already agreed. The offer goes out and an Admin approves it in one tap: the booking then waits for payment, the car is held, and the renter gets one link to sign and pay. You can also have them sign and pay with you: open the booking, **Sign now on this device**, then take the card on this device.
Already sent the offer? Ask the assistant: "Book the offer of CC-10482 now, the customer agreed by phone". It shows a card; **Confirm** sends the same request to an Admin, who approves in one tap.

## Change protection (release 41)

On the booking page, the **Protection** card at the top has one button: **Change protection**.

1. Pick the option. Each shows the price difference, the deposit and what the renter provides. Credit card coverage needs the renter''s card from the coverage list (one that covers this car) and their confirmation that they pay with it; OPCF 27 needs their confirmation that they upload their policy. If the rule says no, ask an Admin: only an Admin can override, with a reason.
2. Write the reason (required; the renter reads it) and press **Change protection**. The price changes at once: more to pay is a balance to collect on the Money tab, nothing is charged by itself. An offer is sent again; a confirmed booking gets one email and the amended agreement.

Switching a booking to the Protection Plan (**Change protection**) uses the car''s own plan price, the same amount the window quotes.

When a renter asks to leave the Protection Plan, the card shows their proof: **Approve**, or **Decline** with a note. Sales changes requests and offers only.

## Unanswered

**Customer service** > **Customers** > **Unanswered**: every customer text with no reply and every missed call not called back, oldest first. Reply or call back from the row; **Mark answered** when it was answered another way. After 15 minutes the team is alerted. Check WhatsApp by hand each morning.

## The request as sent and every offer (release 35)

On a request or a booking, **Original request, as the renter sent it** shows the car, dates, places, coverage, add-ons, note and the price the renter saw, exactly as sent; staff changes never touch it. **Offer history** lists every offer version, newest first: its status, who sent it and when, the car and dates, the message, how the total moved, and the price breakdown.

1. To go back to an old version, press **Revert to this offer** on it. Its car, dates, price, deposit, discount and fees load into the review as a new offer, highlighted.
2. Check the price, then send it in step 3. Nothing changes until you send.

The **Coverage** line at the top says what the renter chose (own insurance OPCF 27, credit card, Protection Plan) and its proof: not sent yet, waiting for review, confirmed, or rejected with the reason.

## Send an offer in three steps (release 35)

1. **Car and dates**: the renter, the dates, the car and where they pick it up and return it.
2. **Price**: filled in from the rate sheet with the checkout''s fees and discounts. Change it only if you agreed another price.
3. **Review and send**: what changed, the message and how the link goes.

Rarely used options (billing an insurer, how it is paid, the calendar) are under **More options**. Send waits while the price is being worked out again after a date change, and one tap sends once.

## Book instantly or Request to book (release 50)

Renters choose on the car page and in the booking form. **Request to book** lands in your requests as always. A request with the chip **Asked to book instantly** is a Gold renter (a complete profile and a verified ID make a renter Gold at once) whose instant booking could not go through (the reason shows on hover): answer it first, with a pay link or an offer.

## The owner''s own trip, instant bookings and Book it now (release 35)

- **Owner booking ($0)**: the owner booked their own car. There is nothing to price or send; get the car ready.
- **Instant (repeat renter)**: a Gold renter or above (Rewards) with a verified licence and nothing owing booked an available car at once and went straight to sign and pay. A renter with a complete profile (legal name, date of birth, home address, mobile) and a verified ID is Gold at once, whatever their points. An Admin can take a renter''s instant booking away from the booking page.
- **Any car, any time**: a Platinum renter''s request on taken dates is a priority request. Fleet answers within 4 hours: confirm, offer an equivalent car or an upgrade, or decline with a reason. Never cancel or move another renter''s booking for it.
- **Book it now** pressed by staff waits for an Admin''s one-tap approval.

## Emergency contact, files and rideshare documents (release 35)

The booking shows the renter''s **Emergency contact** when they gave one: call them when the renter cannot be reached. The **Documents** tab of the booking has **Photos and files**: what the renter added (insurance slip or policy, receipts, tickets, tolls, damage photos) next to the check-in and check-out photos, labelled by stage. You see who added each file and when, and every view is logged. A receipt with an amount raises an Admin To do, a ticket or toll a Finance To do, anything else a customer service To do; pick **Attach to** to tie a file to the toll, claim or cost line it belongs to. You can remove a file. Rideshare and delivery driving are welcome (rental agreement, section 10.3): never tell a renter it is not allowed. When a renter makes **rideshare documents** (Uber, Lyft, DoorDash and others), you get an alert and the booking shows the letters they made.

## Automatic answers (release 36)

Common questions by text, email, WhatsApp, Facebook and Instagram are answered by themselves from the FAQ. **Renter messages** > **Automatic answers** shows what was answered and what was left for a person. A question the FAQ does not answer stays for you: texts in Messages, emails and Meta messages as a To do, **Answer** and the question. Once you text someone, no automatic answer goes to them for 2 hours.

## The card the renter picked, and the two OPCF 27 pages (release 35)

On **Review documents** for a booking:

1. **Option 2**: **Card picked** names the card the renter chose from the list (or typed when it was not listed), and **Card check** says whether it covers this car: *Covers this car*, *Check it* (a card not on the list, a card whose coverage or value limit we do not know, or a car with no value on file) or *Does NOT cover this car* with the reason. **Approve** is refused while the card does not cover the car.
2. **Option 1**: each page says what it is: **pink slip** or **OPCF 27 endorsement page**. **Approve** is refused until both are in. **Reject** needs the reason the renter sees.
3. A renter on OPCF 27 cannot pay until both pages are uploaded, so you see them before the booking is confirmed.

> Tip: Uploading a renter''s insurance yourself? In **Upload a document**, choose **Which page**: Pink slip or OPCF 27 endorsement page.

## Calls, auto-replies and coverage (releases 35 and 36)

- Calls from the Call button are recorded; the transcript, summary and Play recording are on the renter''s, lead''s and booking''s history. Quo calls show their transcript and summary there too.
- Automatic answers reply to common questions on every channel from our FAQ. A question they cannot answer becomes your To do: answer it yourself.
- Card coverage: the renter picks their card and the page checks it against the car. Approve OPCF 27 only with both the pink slip and the endorsement page.
- Rideshare and delivery work is allowed with the documents the renter makes on their booking; the secondary contact is on the booking.
- The mid-trip message asks the renter how the trip is going; a problem reported becomes your To do.

## Calls first, texts after (release 37)

Your main priority is always to be on the phone with people.

1. Answer a ringing call before anything else, and return a missed call at once.
2. **Call before you text.** On a lead, a renter or a booking, **Call** is the first button and **Text** the second.
3. A text is a follow-up: after a call attempt (no answer, a voicemail left), or when the person asked for a text.
4. On your To do and on **Unanswered**, missed calls and call-backs are listed above unanswered texts.

## A lead you handle on a call (release 37)

When you answer or place a call with a lead, add a note on it, or create it from a call, the lead is yours for a limited time (15 minutes, as a Sales claim; an Admin can change it in **Settings** > **Sales**). Every call you handle adds the time again.

- Sales see **Being handled by** your first name and your function with the time, on the lead and in every list. They cannot claim it, call, text or email it, or set an outcome meanwhile, and **Next lead** skips it.
- Another customer service or Fleet person can still work it; their call or note takes the hold over.
- When it ends, the lead goes back to the salesperson who had a claim on it or who brought it, else to the open list. An Admin can **Release hold** earlier.
- A booking made from the lead is credited as always: customer service and Fleet get no sales commission for it.
- Nobody who has not finished onboarding holds a lead.

## The person behind the lead (release 40)

On **Leads**, press **The person** on a card, or open the lead, to see the whole person: contact, account and licence verified (yes or no), bookings and balances, deposit, requests and offers, earlier leads, messages, calls and texts, notes, reviews, incidents, who has handled them, and the **Signals** timeline of everything they did with us. Outside the renter''s window you see it in full while you hold the lead on a call; otherwise you see the contact and account.

## Check-in and check-out on one screen (release 42)

**Start the check-in (pickup)** and **Start the check-out (return)** on the booking, and **Check in** or **Check out** on the To do list, open the same screen field staff use, made for a phone held in one hand:

1. Every part is on one page in the order you do it, with a green tick once it is complete: the ready check, the renter, licence and card (one tap each), the odometer, fuel and keys, the photos, damage, the tracker, then the signatures.
2. What is known is filled in: the odometer and fuel from the Tracker when it reported in the last 30 minutes (else from the car''s last report), the keys, and Standard for the cleanliness of a return. Check each against the car and change what differs.
3. Photos are one tap each: **Take this photo** always shows the next angle.
4. What is optional is folded away: new damage, a note, belongings, a renter who is not there or will not sign.
5. The button at the bottom says what is still needed (for example "Next: Odometer") and takes you to it. When everything is in, press **Hand over the keys** or **Complete the return**.

Nothing was dropped: the condition report still needs every photo, the readings and the signatures, and the database refuses a handover with anything missing. Leave the page and come back: your answers and photos are still there.

**Check in with photos already taken (from the gallery)** is still under the button, for a car that was photographed earlier.

## A late return is a choice (release 42)

A car that comes back after the grace period is never charged by itself. The booking shows **Late return** with how late the car was and five choices, each with what it costs:

1. **Charge as an extension**: every started day late at the booking''s daily rate, as an extension would have cost.
2. **Charge extra days**: you choose the days, from 1 up to the started days, at the daily rate.
3. **Charge the late return fee**: the fee of the rental terms (whole days at the daily rate, the started hours after them at the hourly fee, capped a day).
4. **Charge a custom amount**: type the amount before tax and what it is for. The renter sees the reason.
5. **Waive it**: no charge, with the reason.

Press **Save the late return charge**. The charge goes on the return statement and is taken as every return charge is: from the deposit, then the card on file, then a pay link. The renter gets a message on the booking that says what was chosen, and the booking history keeps who chose and why.

Until someone chooses, nothing is charged for the late return and Fleet has the To do "Late return: choose the charge". Field staff can choose on the return screen as they complete the return.

> Good to know: A custom amount above your single limit, and a waiver by anyone other than an Admin, Finance or Fleet, waits for an Admin: they get the To do "Late return: approve the charge" and press **Approve as asked**, or choose another way. Only an Admin changes a late return that is already decided, and not once it is on a statement or paid.

## Long-term rentals paid weekly

A renter who pays week by week keeps the car until they give notice. On the booking''s **Long-term, paid weekly** card, **Turn on** (customer service, finance and fleet). Each week, **Record a payment** for the rental: the amount is the next week''s price and the return moves 7 days. 48 hours before the return with the week unpaid, the renter gets the pay link and an Admin a To do. When the renter gives notice, **End rental on** with the last day.

## Where a lead came from, and duplicates (release 48)

On **Leads**, each card says where the person came from (ChatGPT, Google search and its terms, an ad, direct) and the first page they opened. A person who wrote twice is one lead: a new form joins their open lead by itself, and "possible duplicate: merge" on a card opens the lead with **Merge** and **Different person**. The steps are in the Sales chapter, "Where a lead came from" and "Duplicate leads".

## Check-in visits (release 50)

Renters on long rentals get a reminder to bring the car in for a free monthly check-in visit, and pick a time in their portal (at the office or by request). You see the same queue as Fleet under **Renters** > **Check-in visits**: answer questions, book a time for a renter who calls (**Book a time for the renter**), and switch visits off for a booking on its booking page if the renter asks. Never tell a renter it is required or that it costs anything.


## Ownership documents in bulk

**Customer service** or **Fleet** > **Cars** > **Ownership documents**

1. Press **Choose the files** and pick every permit photo or PDF at once.
2. Each file is read for its VIN and plate and filed on the car with that VIN. A file whose plate matches a car but whose VIN does not waits below with that car chosen: check it and press **File it on this car**. The owner sees it in their portal under Documents and gets an email.
3. A file that matched no car waits under Waiting for a car: open the file, choose the car and press **File it on this car**, or set it aside with the reason. Fleet has a To do while any file waits.

## Insurance replacement requests from the website

A renter who had an accident can choose **Insurance replacement: I had an accident** when booking. They see no price. Customer service gets the To do **Insurance replacement request: call the insurer**. Call the insurer or adjuster to confirm the claim and the authorized rate, then use **Switch to insurance replacement** on the request: the form starts with the insurer, claim number, adjuster and at fault the renter typed. Never send the renter a price for it.',
  '<p class="gd-p">You answer requests with offers, quote callers, reply to renters, look renters up, and review owner forms. You are often the renter&#39;s first person. There is no commission for customer service, but your help is credited on the booking (Helped by) and on your scorecard.</p><p class="gd-p">Your rail: Queue, Today, Requests, New quote, Renter messages, Find a renter, Calendar, Listings, Similar cars, Owners and enquiries, Owner forms and Scorecard.</p><section class="gd-task" id="customer-service-answer-a-request" data-gd-task><h2 class="gd-h2">Answer a request</h2><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open <b class="gd-ui">Requests and offers</b>: one queue (the numbers at the top are filters; <b class="gd-ui">Active</b> always shows everything), the most urgent first, with how long each renter has waited, the countdown to the 2 hours the site promises, the car&#39;s photo, the renter with <b class="gd-ui">Call</b> and <b class="gd-ui">Text</b>, the licence and one button (<b class="gd-ui">Send offer</b>, <b class="gd-ui">Follow up</b> or <b class="gd-ui">Open</b>). Filter by Active, New, Asked the renter, Changes asked, Offer out, Not paid or Expired; an expired offer moves to Expired after 48 hours.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Waiting shows how long the renter has waited. Open the booking number.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/va/requests</span></div><div class="gd-imgwrap" style="aspect-ratio:1440/640"><img src="/guides/img/va-cs-03-requests-desktop-b3c66d25.jpg" alt="" loading="lazy" decoding="async" width="1440" height="640"><span class="gd-pin" style="left:27.1%;top:17.5%" aria-hidden="true">1</span><span class="gd-pin" style="left:52.8%;top:32.8%" aria-hidden="true">2</span></div></div></figure></div><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol" start="3"><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">On the Review tab, check the request: the car is free, the renter, the places. The offer is already filled in from the request and the rate sheet.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Only if something must change: open Change the car, dates, price or extras (only if needed), change it, then <b class="gd-ui">Save without sending</b> (or <b class="gd-ui">Send the offer</b> when it is ready).</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Add a message and press <b class="gd-ui">Send the offer</b>. Within your limit you can also use <b class="gd-ui">Approve (within my limit)</b> or <b class="gd-ui">Approve and send the pay link</b>.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t">Can&#39;t do it? <b class="gd-ui">Decline</b> with Reason and any alternative. Need to know more? <b class="gd-ui">Ask the renter</b>.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/va/bookings/CC-10069?tab=review</span></div><div class="gd-imgwrap" style="aspect-ratio:1440/1000"><img src="/guides/img/va-cs-04-booking-review-desktop-52c68a73.jpg" alt="" loading="lazy" decoding="async" width="1440" height="1000"><span class="gd-pin" style="left:69.4%;top:24%" aria-hidden="true">3</span><span class="gd-pin" style="left:95.8%;top:98%" aria-hidden="true">4</span></div></div></figure></div><aside class="gd-box gd-box--warn"><span class="gd-lbl">Watch out</span><div>Never trust only what a renter says about dates, prices, payments or promises. Before you confirm or change one, check the booking or offer, the agreement, the payments and our own messages and calls. If our records do not show it, say what they show and ask an Admin. The agents follow the same rule.</div></aside><aside class="gd-box"><span class="gd-lbl">Tip</span><div>Reply within 5 minutes: send the offer, or ask the renter what you need. That is the &quot;First reply in opening hours&quot; measure on your scorecard. Requests waiting longer show in red.</div></aside><p class="gd-p">Opening a request takes it for you: the others see &quot;Being answered by&quot; your name and cannot answer it until you send, decline or leave (20 minutes, renewed while you work). One someone else holds shows who, with the buttons off; it opens to you when their claim runs out, or ask an Admin to take it over. Sales: a request from the website shows &quot;Opens to you at&quot; a time for its first 15 minutes, and a To do task says when it opens; after that whoever opens it first answers it, customer service included.</p></section><section class="gd-task" id="customer-service-an-enquiry-on-an-example-car" data-gd-task><h2 class="gd-h2">An enquiry on an example car</h2><p class="gd-p">Some cars on the site are marked &quot;Example car&quot;: samples that show the kind of cars we rent. A request on one is an enquiry, never a booking.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The task Suggest a similar real car comes to To do with the enquiry number (EQ-1001 and up), the car asked for, the dates and the contact. When a real car was free for those dates, the task names it after <b class="gd-ui">Free:</b> (the same make and model first, else the same class and body at a similar price), and the person was told we have a similar car and will confirm it within 2 hours.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Check the named car is still right for them (or find a real car of the same kind and price that is free for those dates), and make a <b class="gd-ui">New quote</b> for it.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Call or email the person with the car and the price, then mark the task done.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Tip</span><div>Reply within the first reply target, as for any request. Never offer the example car itself: it does not exist.</div></aside></section><section class="gd-task" id="customer-service-a-request-from-a-vehicle-page" data-gd-task><h2 class="gd-h2">A request from a vehicle page</h2><p class="gd-p">Every make, model, year and trim page (carmacars.ca/cars/toyota/rav4/2023/xle, for example) has Request it, for the exact car the person wants.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The request arrives as an enquiry with the car named in the message (&quot;About the car: 2023 Toyota RAV4 XLE&quot;) and an Enquiry task in To do.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">If we have that car, or one close to it, free for their dates, make a <b class="gd-ui">New quote</b> for it. If not, suggest the nearest car of the same kind and price.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Reply by email or phone, then mark the task done.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Tip</span><div>The pages say only what the data says: EPA fuel use, the Canadian trims and our own cars. Never promise equipment the page does not list.</div></aside></section><section class="gd-task" id="customer-service-a-buyer-lead-from-a-buy-page" data-gd-task><h2 class="gd-h2">A buyer lead from a /buy page</h2><p class="gd-p">Every vehicle page has a for-sale twin (carmacars.ca/buy/toyota/rav4/2023/xle) with &quot;Find me this car&quot;, and twins for financing, detailing and body shop work with their own request: a name, an email or phone, and when.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The lead is in <b class="gd-ui">Buyer leads</b> (customer service: <b class="gd-ui">Owners and enquiries</b>), Buyer leads (kind buyer, finance, detailing or body shop), with the car and what they asked, and a To do line for Sales: A buyer asked us to find a car, Someone asked about financing or leasing a car, A detailing request, or A body shop request.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">If one of our cars of that kind is for sale (an Admin flags it with its price), offer it. If not, offer to rent them the car for a week first, and say what we can find. We do not lend or lease: on a financing question, say so and offer the rental. For detailing or body shop work, give a time and a price, and always offer a rental while their car is in (an insurance replacement rental when it is a claim). For mechanical work (a &quot;Mechanical work to arrange&quot; task: an oil change, brakes, tires, a tow and the like), CarmaCars does not do the work: book it with a trusted shop or recommend one, never promise the shop&#39;s price or time, and offer a rental while their car is in.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Press <b class="gd-ui">Take it</b>, then <b class="gd-ui">Update</b> as you go: contacted, qualified, converted or closed with the reason.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Tip</span><div>We mostly rent cars. Never say a car is for sale unless an Admin flagged it; the page shows it with its price when one is.</div></aside></section><section class="gd-task" id="customer-service-send-an-offer-to-a-caller" data-gd-task><h2 class="gd-h2">Send an offer to a caller</h2><p class="gd-p">Open <b class="gd-ui">Send an offer</b> (or <b class="gd-ui">Send an offer</b> beside a car in Find a car). No request needed: one screen, and the renter has the link.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Find the customer by name, phone or email, or press <b class="gd-ui">Add a new customer</b>: full legal name, mobile, email and date of birth. Already on file with that email or phone? Use them: never a second record.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Choose the car (by car code, plate or name; each says Free or Not free), the dates and the places.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">The price: the rate sheet, a total or a rate per day, with the reason for a price you type. The deposit, discounts and fees are set by an Admin; customer service sets the Protection Plan price. Amounts I type, at the top of the price: Before tax, or After tax (HST included) to type what the renter pays, worked back to before tax for you. Or type the Total the renter pays (after tax): under the price, the short notice fee goes first, then (where you may change fees) the young driver fee and the Protection Plan, and the rental charge last.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">How the rental and the deposit are paid (card online, e-Transfer, cash, platform payout, the insurer; deposit by card hold, cash or e-Transfer), who found this client, the message, how long it is open (48 hours at most) and Email, Text or both.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Check the offer as the renter will see it on the right, then press <b class="gd-ui">Send the offer</b>.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Tip</span><div>An offer that is out is changed in place: <b class="gd-ui">More actions</b> &gt; <b class="gd-ui">Edit the offer</b>, change it, then <b class="gd-ui">Send the update</b> or <b class="gd-ui">Save without sending</b>. No need to withdraw it first.</div></aside></section><section class="gd-task" id="customer-service-new-quote-for-a-caller" data-gd-task><h2 class="gd-h2">New quote for a caller</h2><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open <b class="gd-ui">New quote</b>. Choose the Car, the Pickup (any time from now on) and Return.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Choose how the lead came in, then the caller&#39;s Full legal name, Email, Mobile and Date of birth.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Set the Licence class and Damage cover, and note places, extras and what they asked.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Press <b class="gd-ui">Create the request</b>. It opens like any request; send the offer from there.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/va/quotes/new</span></div><div class="gd-imgwrap" style="aspect-ratio:1220/1260"><img src="/guides/img/va-cs-05-new-quote-desktop-4e386b1c.jpg" alt="" loading="lazy" decoding="async" width="1220" height="1260"><span class="gd-pin" style="left:72.1%;top:15.6%" aria-hidden="true">1</span><span class="gd-pin" style="left:72.1%;top:41.7%" aria-hidden="true">2</span><span class="gd-pin" style="left:72.1%;top:72.7%" aria-hidden="true">3</span><span class="gd-pin" style="left:63.9%;top:85.5%" aria-hidden="true">4</span></div></div></figure></div></section><section class="gd-task" id="customer-service-edit-a-booking-a-fee-or-the-renter" data-gd-task><h2 class="gd-h2">Edit a booking, a fee or the renter</h2><p class="gd-p">A booking that is confirmed, on trip or returned is edited directly; the renter&#39;s details are corrected from the booking.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Press <b class="gd-ui">Edit</b> at the top of the booking (or <b class="gd-ui">Extend</b> for a new return only): the return (extend or shorten), the car, the rental charge, each fee, the kilometres and the note. Press <b class="gd-ui">Show the effect</b>: the dates, rental, total and deposit before and after show, nothing saved yet. Tick <b class="gd-ui">Email the renter what changed</b>, or leave it off for a silent correction, then <b class="gd-ui">Save the changes</b>. <b class="gd-ui">Deposit</b> at the top opens the deposit on the Money tab.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Money tab, Fees, <b class="gd-ui">Change or add a fee</b>: a fee forgotten (the young driver fee shows its price for the dates) or a charge of its own.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">What is open shows at once: <b class="gd-ui">Email a pay link</b> or <b class="gd-ui">Text a pay link</b> for exactly that amount, or record cash or an e-Transfer (Rental charges, Collect (the amount) rental, <b class="gd-ui">Cash, e-Transfer or another way (record it)</b>).</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Edit renter</b>: a wrong email, phone, name, licence or address. A new email is their sign-in at once.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">The same renter twice? Under the renter, Possible duplicates: <b class="gd-ui">Merge into this record</b> moves everything of the other record here.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>Each edit is recorded with your name, the time, the reason and the before and after.</div></aside></section><section class="gd-task" id="customer-service-restore-an-earlier-version" data-gd-task><h2 class="gd-h2">Restore an earlier version</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Changed a confirmed booking and need it back as it was? Overview, the folded <b class="gd-ui">Edit the booking</b> section, <b class="gd-ui">Versions of this booking</b>: press <b class="gd-ui">Restore this version</b> on the one to go back to.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The preview shows the new dates, car, rental charge and total, and what the renter would owe or be owed. Nothing changes yet.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Type why and press <b class="gd-ui">Restore version</b> with its number: the dates, the car, the rental charge and the fees go back exactly. Payments are not touched; a difference is a balance or a credit, as with any edit.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>Customer service and Sales can restore while Program settings let staff change bookings, with the same checks as Edit (the car must be free).</div></aside></section><section class="gd-task" id="customer-service-renter-messages-and-find-a-renter" data-gd-task><h2 class="gd-h2">Renter messages and Find a renter</h2><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Renter messages</b> lists the latest messages with their booking. Open the booking to reply, then press <b class="gd-ui">Send</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Find a renter</b>: search by name, email, phone or booking number.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">To open a renter&#39;s private details, press <b class="gd-ui">Open with a reason</b>. The reason is kept in the access log.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/va/messages</span></div><div class="gd-imgwrap" style="aspect-ratio:1440/260"><img src="/guides/img/va-cs-06-messages-desktop-3441fa91.jpg" alt="" loading="lazy" decoding="async" width="1440" height="260"><span class="gd-pin" style="left:32.6%;top:48.5%" aria-hidden="true">1</span></div></div></figure></div></section><section class="gd-task" id="customer-service-add-a-car-for-an-owner" data-gd-task><h2 class="gd-h2">Add a car for an owner</h2><p class="gd-p">Open <b class="gd-ui">Owners</b> &gt; <b class="gd-ui">Add a car for an owner</b> (fleet: under Cars). You enter everything for the owner; they never fill in the application.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The owner: find them by name, email or phone, or choose New owner and enter the name, email, phone and address.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The car: type the VIN. The car is looked up at once and shown in one line with the year, make, model, trim and details (Edit if something is wrong). No VIN at hand: add it by its plate and choose the year, make and model. Tap the colour and check the class. Upload the ownership permit, the insurance slip and the lender&#39;s information if you have them. Photos are optional.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Terms and first invoice: what was agreed with the owner, to the cent. An Admin checks them before anything is sent.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Who sourced the owner: Entered for CarmaCars, or I sourced this owner. The owner signs in the owner portal after one email (no paper signature).</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Press <b class="gd-ui">Add the car and send to an Admin</b>. The application waits in the Admin&#39;s Applications, marked Entered by staff with your name. When the Admin approves, the owner gets one email to review and sign.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>A fleet supplier (a corporation leasing its cars to CarmaCars): choose New owner, <b class="gd-ui">A corporation</b>, then Route <b class="gd-ui">Fleet supplier: leases the cars to CarmaCars</b>. The default lease terms are set at once. For the car, enter the VIN, the plate and the ownership copy, choose its tier, <b class="gd-ui">Regular</b> or <b class="gd-ui">Troubled</b> (it is set once), and who it is registered to now (for a car moving in or bought, the name and address on the ownership and the date). Its ServiceOntario forms are filled in at once. No terms, no invoices and no paper signing: the supplier signs in the owner portal. The car goes on the lease when an Admin approves it.</div></aside></section><section class="gd-task" id="customer-service-owners-the-checklist-the-photos-and-the-forms-release-34" data-gd-task><h2 class="gd-h2">Owners: the checklist, the photos and the forms (release 34)</h2><p class="gd-p">Open <b class="gd-ui">Owners</b> (customer service and fleet), then an owner. Search finds any owner by name, email, plate or VIN.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The <b class="gd-ui">Onboarding checklist</b>: per car, each step done, to do (and who it waits on), blocked (and why) or not needed, with the one button to press.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Onboarding photos</b>: <b class="gd-ui">Replace</b> or <b class="gd-ui">Remove</b> (with a reason) a wrong ownership permit, insurance slip or lender&#39;s letter, or <b class="gd-ui">Approve</b> or mark it <b class="gd-ui">Not accepted</b> (the owner reads why). A replaced photo is checked again.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Government forms</b>: each ServiceOntario form the car needs, made by themselves, with its status, the date it was made and its download.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Add cars from a list of VINs</b> for the owner: paste or upload, <b class="gd-ui">Preview</b>, <b class="gd-ui">Add</b>.</div></li></ol></div></section><section class="gd-task" id="customer-service-owner-forms-forms-c-and-d" data-gd-task><h2 class="gd-h2">Owner forms (Forms C and D)</h2><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open <b class="gd-ui">Owner forms</b>. Each row is a scan an owner uploaded before November 2026 (Forms C and D are signed on screen since then), with the witnesses and the status.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Press Open to read the scan. Check every page is there and signed, with each witness&#39;s signature and name.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Press <b class="gd-ui">Approve</b>, or <b class="gd-ui">Send back</b> with What to fix (the owner reads this).</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/va/owner-forms</span></div><div class="gd-imgwrap" style="aspect-ratio:1440/300"><img src="/guides/img/va-cs-08-owner-forms-desktop-eceaee0b.jpg" alt="" loading="lazy" decoding="async" width="1440" height="300"><span class="gd-pin" style="left:68.6%;top:36.7%" aria-hidden="true">2</span><span class="gd-pin" style="left:76.7%;top:36.7%" aria-hidden="true">3</span></div></div></figure></div></section><section class="gd-task" id="customer-service-rental-agreements-are-signed-online-only" data-gd-task><h2 class="gd-h2">Rental agreements are signed online only</h2><p class="gd-p">A rental agreement, or a booking change, is signed by the renter in their portal or on the phone at the handover (the e-signature). A copy signed on paper is not accepted or recorded: send the renter the link again from the booking. One recorded before November 2026 stays readable under Signed on paper.</p></section><section class="gd-task" id="customer-service-signatures-on-the-spot-or-by-link" data-gd-task><h2 class="gd-h2">Signatures on the spot, or by link</h2><p class="gd-p">A renter or an additional driver who has not signed yet.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">On the booking, press <b class="gd-ui">Sign now on this device</b>. Confirm the name and that you saw the original licence, then <b class="gd-ui">Hand the device to</b> the signer.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Or press <b class="gd-ui">Email the signing link</b> or <b class="gd-ui">Text the signing link</b>: they sign on their own phone.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">The licence comes first: the renter uploads it from the request, and the offer cannot be accepted without it.</div></li></ol></div></section><section class="gd-task" id="customer-service-the-booking-s-rental-agreements" data-gd-task><h2 class="gd-h2">The booking&#39;s rental agreements</h2><p class="gd-p">The Rental agreements card keeps both agreements in step with the booking.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Any change after signing makes a new version by itself. A change to the dates, the price, the car, the drivers or the coverage waits for the renter&#39;s signature: they get the link by email and text, and the card says &quot;Agreement v3 waiting for signature&quot;.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Resend the signing links</b>, or press the button with their first name beside it to have them sign on your device.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Fields still blank (a licence expiry, an insurer&#39;s policy number) are listed: type them and press <b class="gd-ui">Save the missing fields</b>. Check-in stops on a field a claim needs until it is filled or an Admin overrides.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Every signature: a code to the signer&#39;s phone or email, the key terms initialled, three consents, a drawn signature.</div></li></ol></div></section><section class="gd-task" id="customer-service-check-renter-documents" data-gd-task><h2 class="gd-h2">Check renter documents</h2><p class="gd-p">The renter&#39;s licence photos, selfie and proof of coverage, before the handover.</p><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>The site checks each licence and selfie within minutes, in the name of the customer service agent, and approves the clear ones: every check a Pass and the selfie the same person as the licence photo. The rest wait for you, and the task says why. An ID still waiting 2 hours before the pickup alerts Admins every 10 minutes until someone takes it.</div></aside><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open the task &quot;identity documents or coverage proof to review&quot;, or open the booking: <b class="gd-ui">Review</b> shows the documents of any booking being arranged or under way, with no task needed.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Every licence image, selfie and proof of coverage of the booking is on one screen, with what to check written once above them: the selfie matches, no alteration, the coverage is active to the return date.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Under each driver, the licence reader lists what it read (from the back&#39;s barcode, else the photo) and one line per check, Pass or Flag: photos sharp and whole, valid to the return, class accepted, old enough at pickup, name and date of birth match the driver, the Ontario number, front and back the same licence, and the main driver&#39;s Ontario licence. Look closely at each Flag.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">One is wrong? Open <b class="gd-ui">Reject this one</b> under it, type the reason the renter reads and press <b class="gd-ui">Reject</b>.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Then press <b class="gd-ui">Approve all</b>: everything still waiting is approved at once (the Protection Plan too). A document the system refuses is named with the reason; the rest are approved.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t">Need to look again at a document already decided, or at a page of the proof of coverage? Press <b class="gd-ui">View</b> beside it: it opens for one minute and the view is logged. After the 90-day removal it reads <b class="gd-ui">Removed on</b> and the date.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>The name on the card (release 48). Names are compared the way people write them: a middle name, an initial, a shorter first name, accents, order and hyphens do not matter. A card that still differs never blocks the booking: you get the To do <b class="gd-ui">Check the name on the card</b>. Check the card and the licence, then press <b class="gd-ui">Accept this card</b> in the coverage part and write a short reason (it goes in the booking history), or contact the renter. A typed signature whose name differs comes as <b class="gd-ui">Check a typed signature</b>: check the licence and correct the name if needed. An Admin can turn the card rule off in Program settings, <b class="gd-ui">Card in the renter&#39;s name</b>.</div></aside><aside class="gd-box"><span class="gd-lbl">Tip</span><div>Each opening is logged. An Admin can do the same from Admin &gt; To do. Field staff review the licence images (not the coverage) of bookings on their own jobs in the next 7 days from their My jobs: the booking history says the role, field.</div></aside><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>Main driver: Ontario licence needed. When the main driver&#39;s licence is from elsewhere, they are moved to additional driver (their photos and checks stay; you still review them) and pickup is blocked until a driver with an Ontario licence is the main driver. The renter adds one from their booking. Only an Admin can undo the swap or let it go with a reason.</div></aside><p class="gd-p"><b class="gd-ui">Approve all (n)</b> counts only what it can approve right now (release 48). A proof of coverage that is missing a page is not counted: under Coverage it says <b class="gd-ui">Waiting for the renter</b> and names the page (their pink slip, or the OPCF 27 endorsement page of their policy), and each page sent is labelled. The renter&#39;s checklist asks for exactly that page, with an example picture, so there is nothing to chase by hand. The Protection Plan is counted once the booking is paid.</p></section><section class="gd-task" id="customer-service-which-credit-cards-include-rental-car-coverage" data-gd-task><h2 class="gd-h2">Which credit cards include rental car coverage?</h2><p class="gd-p">Renters ask this often. <b class="gd-ui">Renters</b> &gt; <b class="gd-ui">Card coverage</b> (every function has it under Rentals or Bookings) is your quick reference: what to say, what to check, and the list.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Send the renter <span class="gd-url">carmacars.ca/credit-card-rental-coverage</span>: each card&#39;s car value limit (MSRP), longest rental, key exclusions, its official guide and the day we last checked it.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Ask which car they want. Most Canadian cards stop at a car priced $65,000 or $85,000, and many luxury models are priced higher. Give them the car&#39;s model year and trim so they can check.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Never tell a renter they are covered. Their card&#39;s issuer decides that: ask them to call the number on the back of their card about this car and these dates. CarmaCars does not decide claims.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Over the limit, an excluded make, a debit card or a longer rental than the card allows: offer OPCF 27 on their own auto policy or the CarmaCars Protection Plan.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Tip</span><div>A card marked Unverified came from a published summary, not the issuer&#39;s guide. Something wrong or out of date in the list? Tell an Admin: they correct it in Settings &gt; Card coverage.</div></aside></section><section class="gd-task" id="customer-service-review-requests" data-gd-task><h2 class="gd-h2">Review requests</h2><p class="gd-p">Renters are asked for a review by email and text after each trip. <b class="gd-ui">Renters</b> &gt; <b class="gd-ui">Review requests</b> shows the ones on hold and the Google reviews to match.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">On hold: the booking has a charge that is not settled or waived yet (late return, kilometres, fuel, cleaning, smoking, damage, tolls) or an open incident. It leaves the list by itself once the charges are settled or waived.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The renter should be asked now anyway? Press <b class="gd-ui">Send anyway</b>. Should never be asked? Press <b class="gd-ui">Do not ask</b>.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Google reviews: a possible match to a renter shows &quot;possible match&quot;. Press <b class="gd-ui">Confirm</b> if it is them, <b class="gd-ui">Not this renter</b> if not, or <b class="gd-ui">Match to a booking</b> with the booking number.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">A review that came another way (Turo, a text, a call, email): press <b class="gd-ui">Add a customer review</b> and type the customer&#39;s first name and last initial, the source, the date received, the rating and their words exactly as received, with a screenshot if you have one. It shows on the site with its source. Never write or change a review for a customer.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">On a booking, the card Review requests has <b class="gd-ui">Ask for a review</b> (for example after a call that went well) and <b class="gd-ui">Mark reviewed</b> when the renter says they already left one.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Tip</span><div>Never offer anything for a review and never ask only happy renters: everyone gets the same message and the same Google link.</div></aside></section><section class="gd-task" id="customer-service-a-change-to-a-confirmed-booking" data-gd-task><h2 class="gd-h2">A change to a confirmed booking</h2><p class="gd-p">On a booking&#39;s Changes tab you can propose new dates, times or another car, as an Admin does: set the change, write the reason, press <b class="gd-ui">Preview the price</b>, then <b class="gd-ui">Send to the renter</b>. The renter has 48 hours to accept and sign the amendment. You also send a new signing link to an additional driver from the booking screen.</p></section><section class="gd-task" id="customer-service-a-late-return" data-gd-task><h2 class="gd-h2">A late return</h2><p class="gd-p">A booking past its return time shows the late return panel. The renter can still extend in their booking while they have the car: the extension counts from the original return time, it is approved at once when the car is free, and paying it stops the late notices. Point them to <b class="gd-ui">Extend</b> first. Otherwise work it in order:</p><div class="gd-tablewrap" tabindex="0" role="region" aria-label="Table"><table class="gd-table"><thead><tr><th scope="col">Button</th><th scope="col">When</th></tr></thead><tbody><tr><td><b class="gd-ui">Log a call</b></td><td>Record each call to the renter and what they said.</td></tr><tr><td><b class="gd-ui">Send T13</b></td><td>The first late notice email.</td></tr><tr><td><b class="gd-ui">Send T14 (final notice)</b></td><td>The final notice.</td></tr><tr><td><b class="gd-ui">Request disable</b></td><td>Ask an Admin to approve disabling the car.</td></tr><tr><td><b class="gd-ui">Open an incident</b></td><td>When the car is not coming back as planned.</td></tr></tbody></table></div></section><section class="gd-task" id="customer-service-booked-when-the-renter-accepts-release-28" data-gd-task><h2 class="gd-h2">Booked when the renter accepts (release 28)</h2><p class="gd-p">A renter who approves the offer has booked the car, even before paying: the booking shows <b class="gd-ui">Booked, payment due</b> and holds the car everywhere. Collect the payment before the pickup (a <b class="gd-ui">Booked, payment due</b> To do comes 48 hours before). When you send an offer, the renter&#39;s view is right under <b class="gd-ui">Send the offer</b>.</p></section><section class="gd-task" id="customer-service-when-a-check-stops-the-pickup-or-the-return-release-33" data-gd-task><h2 class="gd-h2">When a check stops the pickup or the return (release 33)</h2><p class="gd-p">On the booking page, <b class="gd-ui">What stops the pickup now</b> (or the return) lists each check that stops it, in plain words. When the trip must go ahead anyway, press <b class="gd-ui">Ask an Admin to override the pickup</b> (or the return), give the actual time, the km and fuel if you know them, and why. An Admin gets an alert and approves in one tap; the pickup (or the return) is then recorded with the time you entered, and the booking&#39;s history says who asked and who approved. You can cancel your request while it waits. A trip that happened and was never recorded: <b class="gd-ui">Ask to record a past trip</b> with both times; once an Admin approves, the booking lands in Returned so the deposit can be settled.</p></section><section class="gd-task" id="customer-service-book-it-now-release-33" data-gd-task><h2 class="gd-h2">Book it now (release 33)</h2><p class="gd-p">When you send an offer, tick <b class="gd-ui">Book it now (no renter approval)</b> when the renter has already agreed. The offer goes out and an Admin approves it in one tap: the booking then waits for payment, the car is held, and the renter gets one link to sign and pay. You can also have them sign and pay with you: open the booking, <b class="gd-ui">Sign now on this device</b>, then take the card on this device. Already sent the offer? Ask the assistant: &quot;Book the offer of CC-10482 now, the customer agreed by phone&quot;. It shows a card; <b class="gd-ui">Confirm</b> sends the same request to an Admin, who approves in one tap.</p></section><section class="gd-task" id="customer-service-change-protection-release-41" data-gd-task><h2 class="gd-h2">Change protection (release 41)</h2><p class="gd-p">On the booking page, the <b class="gd-ui">Protection</b> card at the top has one button: <b class="gd-ui">Change protection</b>.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Pick the option. Each shows the price difference, the deposit and what the renter provides. Credit card coverage needs the renter&#39;s card from the coverage list (one that covers this car) and their confirmation that they pay with it; OPCF 27 needs their confirmation that they upload their policy. If the rule says no, ask an Admin: only an Admin can override, with a reason.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Write the reason (required; the renter reads it) and press <b class="gd-ui">Change protection</b>. The price changes at once: more to pay is a balance to collect on the Money tab, nothing is charged by itself. An offer is sent again; a confirmed booking gets one email and the amended agreement.</div></li></ol></div><p class="gd-p">Switching a booking to the Protection Plan (<b class="gd-ui">Change protection</b>) uses the car&#39;s own plan price, the same amount the window quotes.</p><p class="gd-p">When a renter asks to leave the Protection Plan, the card shows their proof: <b class="gd-ui">Approve</b>, or <b class="gd-ui">Decline</b> with a note. Sales changes requests and offers only.</p></section><section class="gd-task" id="customer-service-unanswered" data-gd-task><h2 class="gd-h2">Unanswered</h2><p class="gd-p"><b class="gd-ui">Customer service</b> &gt; <b class="gd-ui">Customers</b> &gt; <b class="gd-ui">Unanswered</b>: every customer text with no reply and every missed call not called back, oldest first. Reply or call back from the row; <b class="gd-ui">Mark answered</b> when it was answered another way. After 15 minutes the team is alerted. Check WhatsApp by hand each morning.</p></section><section class="gd-task" id="customer-service-the-request-as-sent-and-every-offer-release-35" data-gd-task><h2 class="gd-h2">The request as sent and every offer (release 35)</h2><p class="gd-p">On a request or a booking, <b class="gd-ui">Original request, as the renter sent it</b> shows the car, dates, places, coverage, add-ons, note and the price the renter saw, exactly as sent; staff changes never touch it. <b class="gd-ui">Offer history</b> lists every offer version, newest first: its status, who sent it and when, the car and dates, the message, how the total moved, and the price breakdown.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">To go back to an old version, press <b class="gd-ui">Revert to this offer</b> on it. Its car, dates, price, deposit, discount and fees load into the review as a new offer, highlighted.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Check the price, then send it in step 3. Nothing changes until you send.</div></li></ol></div><p class="gd-p">The <b class="gd-ui">Coverage</b> line at the top says what the renter chose (own insurance OPCF 27, credit card, Protection Plan) and its proof: not sent yet, waiting for review, confirmed, or rejected with the reason.</p></section><section class="gd-task" id="customer-service-send-an-offer-in-three-steps-release-35" data-gd-task><h2 class="gd-h2">Send an offer in three steps (release 35)</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Car and dates</b>: the renter, the dates, the car and where they pick it up and return it.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Price</b>: filled in from the rate sheet with the checkout&#39;s fees and discounts. Change it only if you agreed another price.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Review and send</b>: what changed, the message and how the link goes.</div></li></ol></div><p class="gd-p">Rarely used options (billing an insurer, how it is paid, the calendar) are under <b class="gd-ui">More options</b>. Send waits while the price is being worked out again after a date change, and one tap sends once.</p></section><section class="gd-task" id="customer-service-book-instantly-or-request-to-book-release-50" data-gd-task><h2 class="gd-h2">Book instantly or Request to book (release 50)</h2><p class="gd-p">Renters choose on the car page and in the booking form. <b class="gd-ui">Request to book</b> lands in your requests as always. A request with the chip <b class="gd-ui">Asked to book instantly</b> is a Gold renter (a complete profile and a verified ID make a renter Gold at once) whose instant booking could not go through (the reason shows on hover): answer it first, with a pay link or an offer.</p></section><section class="gd-task" id="customer-service-the-owner-s-own-trip-instant-bookings-and-book-it-now-releas" data-gd-task><h2 class="gd-h2">The owner&#39;s own trip, instant bookings and Book it now (release 35)</h2><ul class="gd-ul"><li><b class="gd-ui">Owner booking ($0)</b>: the owner booked their own car. There is nothing to price or send; get the car ready.</li><li><b class="gd-ui">Instant (repeat renter)</b>: a Gold renter or above (Rewards) with a verified licence and nothing owing booked an available car at once and went straight to sign and pay. A renter with a complete profile (legal name, date of birth, home address, mobile) and a verified ID is Gold at once, whatever their points. An Admin can take a renter&#39;s instant booking away from the booking page.</li><li><b class="gd-ui">Any car, any time</b>: a Platinum renter&#39;s request on taken dates is a priority request. Fleet answers within 4 hours: confirm, offer an equivalent car or an upgrade, or decline with a reason. Never cancel or move another renter&#39;s booking for it.</li><li><b class="gd-ui">Book it now</b> pressed by staff waits for an Admin&#39;s one-tap approval.</li></ul></section><section class="gd-task" id="customer-service-emergency-contact-files-and-rideshare-documents-release-35" data-gd-task><h2 class="gd-h2">Emergency contact, files and rideshare documents (release 35)</h2><p class="gd-p">The booking shows the renter&#39;s <b class="gd-ui">Emergency contact</b> when they gave one: call them when the renter cannot be reached. The <b class="gd-ui">Documents</b> tab of the booking has <b class="gd-ui">Photos and files</b>: what the renter added (insurance slip or policy, receipts, tickets, tolls, damage photos) next to the check-in and check-out photos, labelled by stage. You see who added each file and when, and every view is logged. A receipt with an amount raises an Admin To do, a ticket or toll a Finance To do, anything else a customer service To do; pick <b class="gd-ui">Attach to</b> to tie a file to the toll, claim or cost line it belongs to. You can remove a file. Rideshare and delivery driving are welcome (rental agreement, section 10.3): never tell a renter it is not allowed. When a renter makes <b class="gd-ui">rideshare documents</b> (Uber, Lyft, DoorDash and others), you get an alert and the booking shows the letters they made.</p></section><section class="gd-task" id="customer-service-automatic-answers-release-36" data-gd-task><h2 class="gd-h2">Automatic answers (release 36)</h2><p class="gd-p">Common questions by text, email, WhatsApp, Facebook and Instagram are answered by themselves from the FAQ. <b class="gd-ui">Renter messages</b> &gt; <b class="gd-ui">Automatic answers</b> shows what was answered and what was left for a person. A question the FAQ does not answer stays for you: texts in Messages, emails and Meta messages as a To do, <b class="gd-ui">Answer</b> and the question. Once you text someone, no automatic answer goes to them for 2 hours.</p></section><section class="gd-task" id="customer-service-the-card-the-renter-picked-and-the-two-opcf-27-pages-release" data-gd-task><h2 class="gd-h2">The card the renter picked, and the two OPCF 27 pages (release 35)</h2><p class="gd-p">On <b class="gd-ui">Review documents</b> for a booking:</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Option 2</b>: <b class="gd-ui">Card picked</b> names the card the renter chose from the list (or typed when it was not listed), and <b class="gd-ui">Card check</b> says whether it covers this car: <em>Covers this car</em>, <em>Check it</em> (a card not on the list, a card whose coverage or value limit we do not know, or a car with no value on file) or <em>Does NOT cover this car</em> with the reason. <b class="gd-ui">Approve</b> is refused while the card does not cover the car.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Option 1</b>: each page says what it is: <b class="gd-ui">pink slip</b> or <b class="gd-ui">OPCF 27 endorsement page</b>. <b class="gd-ui">Approve</b> is refused until both are in. <b class="gd-ui">Reject</b> needs the reason the renter sees.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">A renter on OPCF 27 cannot pay until both pages are uploaded, so you see them before the booking is confirmed.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Tip</span><div>Uploading a renter&#39;s insurance yourself? In <b class="gd-ui">Upload a document</b>, choose <b class="gd-ui">Which page</b>: Pink slip or OPCF 27 endorsement page.</div></aside></section><section class="gd-task" id="customer-service-calls-auto-replies-and-coverage-releases-35-and-36" data-gd-task><h2 class="gd-h2">Calls, auto-replies and coverage (releases 35 and 36)</h2><ul class="gd-ul"><li>Calls from the Call button are recorded; the transcript, summary and Play recording are on the renter&#39;s, lead&#39;s and booking&#39;s history. Quo calls show their transcript and summary there too.</li><li>Automatic answers reply to common questions on every channel from our FAQ. A question they cannot answer becomes your To do: answer it yourself.</li><li>Card coverage: the renter picks their card and the page checks it against the car. Approve OPCF 27 only with both the pink slip and the endorsement page.</li><li>Rideshare and delivery work is allowed with the documents the renter makes on their booking; the secondary contact is on the booking.</li><li>The mid-trip message asks the renter how the trip is going; a problem reported becomes your To do.</li></ul></section><section class="gd-task" id="customer-service-calls-first-texts-after-release-37" data-gd-task><h2 class="gd-h2">Calls first, texts after (release 37)</h2><p class="gd-p">Your main priority is always to be on the phone with people.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Answer a ringing call before anything else, and return a missed call at once.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Call before you text.</b> On a lead, a renter or a booking, <b class="gd-ui">Call</b> is the first button and <b class="gd-ui">Text</b> the second.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">A text is a follow-up: after a call attempt (no answer, a voicemail left), or when the person asked for a text.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">On your To do and on <b class="gd-ui">Unanswered</b>, missed calls and call-backs are listed above unanswered texts.</div></li></ol></div></section><section class="gd-task" id="customer-service-a-lead-you-handle-on-a-call-release-37" data-gd-task><h2 class="gd-h2">A lead you handle on a call (release 37)</h2><p class="gd-p">When you answer or place a call with a lead, add a note on it, or create it from a call, the lead is yours for a limited time (15 minutes, as a Sales claim; an Admin can change it in <b class="gd-ui">Settings</b> &gt; <b class="gd-ui">Sales</b>). Every call you handle adds the time again.</p><ul class="gd-ul"><li>Sales see <b class="gd-ui">Being handled by</b> your first name and your function with the time, on the lead and in every list. They cannot claim it, call, text or email it, or set an outcome meanwhile, and <b class="gd-ui">Next lead</b> skips it.</li><li>Another customer service or Fleet person can still work it; their call or note takes the hold over.</li><li>When it ends, the lead goes back to the salesperson who had a claim on it or who brought it, else to the open list. An Admin can <b class="gd-ui">Release hold</b> earlier.</li><li>A booking made from the lead is credited as always: customer service and Fleet get no sales commission for it.</li><li>Nobody who has not finished onboarding holds a lead.</li></ul></section><section class="gd-task" id="customer-service-the-person-behind-the-lead-release-40" data-gd-task><h2 class="gd-h2">The person behind the lead (release 40)</h2><p class="gd-p">On <b class="gd-ui">Leads</b>, press <b class="gd-ui">The person</b> on a card, or open the lead, to see the whole person: contact, account and licence verified (yes or no), bookings and balances, deposit, requests and offers, earlier leads, messages, calls and texts, notes, reviews, incidents, who has handled them, and the <b class="gd-ui">Signals</b> timeline of everything they did with us. Outside the renter&#39;s window you see it in full while you hold the lead on a call; otherwise you see the contact and account.</p></section><section class="gd-task" id="customer-service-check-in-and-check-out-on-one-screen-release-42" data-gd-task><h2 class="gd-h2">Check-in and check-out on one screen (release 42)</h2><p class="gd-p"><b class="gd-ui">Start the check-in (pickup)</b> and <b class="gd-ui">Start the check-out (return)</b> on the booking, and <b class="gd-ui">Check in</b> or <b class="gd-ui">Check out</b> on the To do list, open the same screen field staff use, made for a phone held in one hand:</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Every part is on one page in the order you do it, with a green tick once it is complete: the ready check, the renter, licence and card (one tap each), the odometer, fuel and keys, the photos, damage, the tracker, then the signatures.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">What is known is filled in: the odometer and fuel from the Tracker when it reported in the last 30 minutes (else from the car&#39;s last report), the keys, and Standard for the cleanliness of a return. Check each against the car and change what differs.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Photos are one tap each: <b class="gd-ui">Take this photo</b> always shows the next angle.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">What is optional is folded away: new damage, a note, belongings, a renter who is not there or will not sign.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">The button at the bottom says what is still needed (for example &quot;Next: Odometer&quot;) and takes you to it. When everything is in, press <b class="gd-ui">Hand over the keys</b> or <b class="gd-ui">Complete the return</b>.</div></li></ol></div><p class="gd-p">Nothing was dropped: the condition report still needs every photo, the readings and the signatures, and the database refuses a handover with anything missing. Leave the page and come back: your answers and photos are still there.</p><p class="gd-p"><b class="gd-ui">Check in with photos already taken (from the gallery)</b> is still under the button, for a car that was photographed earlier.</p></section><section class="gd-task" id="customer-service-a-late-return-is-a-choice-release-42" data-gd-task><h2 class="gd-h2">A late return is a choice (release 42)</h2><p class="gd-p">A car that comes back after the grace period is never charged by itself. The booking shows <b class="gd-ui">Late return</b> with how late the car was and five choices, each with what it costs:</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Charge as an extension</b>: every started day late at the booking&#39;s daily rate, as an extension would have cost.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Charge extra days</b>: you choose the days, from 1 up to the started days, at the daily rate.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Charge the late return fee</b>: the fee of the rental terms (whole days at the daily rate, the started hours after them at the hourly fee, capped a day).</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Charge a custom amount</b>: type the amount before tax and what it is for. The renter sees the reason.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t"><b class="gd-ui">Waive it</b>: no charge, with the reason.</div></li></ol></div><p class="gd-p">Press <b class="gd-ui">Save the late return charge</b>. The charge goes on the return statement and is taken as every return charge is: from the deposit, then the card on file, then a pay link. The renter gets a message on the booking that says what was chosen, and the booking history keeps who chose and why.</p><p class="gd-p">Until someone chooses, nothing is charged for the late return and Fleet has the To do &quot;Late return: choose the charge&quot;. Field staff can choose on the return screen as they complete the return.</p><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>A custom amount above your single limit, and a waiver by anyone other than an Admin, Finance or Fleet, waits for an Admin: they get the To do &quot;Late return: approve the charge&quot; and press <b class="gd-ui">Approve as asked</b>, or choose another way. Only an Admin changes a late return that is already decided, and not once it is on a statement or paid.</div></aside></section><section class="gd-task" id="customer-service-long-term-rentals-paid-weekly" data-gd-task><h2 class="gd-h2">Long-term rentals paid weekly</h2><p class="gd-p">A renter who pays week by week keeps the car until they give notice. On the booking&#39;s <b class="gd-ui">Long-term, paid weekly</b> card, <b class="gd-ui">Turn on</b> (customer service, finance and fleet). Each week, <b class="gd-ui">Record a payment</b> for the rental: the amount is the next week&#39;s price and the return moves 7 days. 48 hours before the return with the week unpaid, the renter gets the pay link and an Admin a To do. When the renter gives notice, <b class="gd-ui">End rental on</b> with the last day.</p></section><section class="gd-task" id="customer-service-where-a-lead-came-from-and-duplicates-release-48" data-gd-task><h2 class="gd-h2">Where a lead came from, and duplicates (release 48)</h2><p class="gd-p">On <b class="gd-ui">Leads</b>, each card says where the person came from (ChatGPT, Google search and its terms, an ad, direct) and the first page they opened. A person who wrote twice is one lead: a new form joins their open lead by itself, and &quot;possible duplicate: merge&quot; on a card opens the lead with <b class="gd-ui">Merge</b> and <b class="gd-ui">Different person</b>. The steps are in the Sales chapter, &quot;Where a lead came from&quot; and &quot;Duplicate leads&quot;.</p></section><section class="gd-task" id="customer-service-check-in-visits-release-50" data-gd-task><h2 class="gd-h2">Check-in visits (release 50)</h2><p class="gd-p">Renters on long rentals get a reminder to bring the car in for a free monthly check-in visit, and pick a time in their portal (at the office or by request). You see the same queue as Fleet under <b class="gd-ui">Renters</b> &gt; <b class="gd-ui">Check-in visits</b>: answer questions, book a time for a renter who calls (<b class="gd-ui">Book a time for the renter</b>), and switch visits off for a booking on its booking page if the renter asks. Never tell a renter it is required or that it costs anything.</p></section><section class="gd-task" id="customer-service-ownership-documents-in-bulk" data-gd-task><h2 class="gd-h2">Ownership documents in bulk</h2><p class="gd-p"><b class="gd-ui">Customer service</b> or <b class="gd-ui">Fleet</b> &gt; <b class="gd-ui">Cars</b> &gt; <b class="gd-ui">Ownership documents</b></p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Press <b class="gd-ui">Choose the files</b> and pick every permit photo or PDF at once.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Each file is read for its VIN and plate and filed on the car with that VIN. A file whose plate matches a car but whose VIN does not waits below with that car chosen: check it and press <b class="gd-ui">File it on this car</b>. The owner sees it in their portal under Documents and gets an email.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">A file that matched no car waits under Waiting for a car: open the file, choose the car and press <b class="gd-ui">File it on this car</b>, or set it aside with the reason. Fleet has a To do while any file waits.</div></li></ol></div></section><section class="gd-task" id="customer-service-insurance-replacement-requests-from-the-website" data-gd-task><h2 class="gd-h2">Insurance replacement requests from the website</h2><p class="gd-p">A renter who had an accident can choose <b class="gd-ui">Insurance replacement: I had an accident</b> when booking. They see no price. Customer service gets the To do <b class="gd-ui">Insurance replacement request: call the insurer</b>. Call the insurer or adjuster to confirm the claim and the authorized rate, then use <b class="gd-ui">Switch to insurance replacement</b> on the request: the form starts with the insurer, claim number, adjuster and at fault the renter typed. Never send the renter a price for it.</p></section>');
-- GUIDES 7401 END
