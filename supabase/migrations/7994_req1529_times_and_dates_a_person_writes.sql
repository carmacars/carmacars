-- REQ-1529: To dos read on the live site on Jan 1 after train 6z08 that no person would write so:
-- "ends Jan 3, 03:00 pm", "120 minutes overdue", "authorized up to 2026-12-31", "Thank you.". Our automatic reply". And the
-- "offer an extension" To do stayed open, with the old end, after the rental was extended or returned (only its lead was closed).
create or replace function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_old in d) = 0 then raise exception '% no longer contains: %', p_fn, left(p_old, 80); end if;
  execute replace(d, p_old, p_new);
end $$;

-- 1. no "03:00 pm" from any function: the hour has no zero in front
do $$
declare f record; n integer := 0;
begin
  for f in select p.oid, pg_get_functiondef(p.oid) as d from pg_proc p
            where p.prokind = 'f' and p.pronamespace in ('app'::regnamespace, 'public'::regnamespace) and p.prosrc ~ '(?<!FM)HH12:MI [aA][mM]' loop
    execute replace(regexp_replace(f.d, '(?<!FM)HH12:MI [aA][mM]', 'FMHH12:MI am', 'g'), 'Mon DD, ', 'Mon FMDD, ');
    n := n + 1;
  end loop;
  if n = 0 then raise exception '7994: no function writes the time this way any more'; end if;
end $$;

-- 2. whatever reaches staff_alert by another road: the same for a time, and a date in words
select pg_temp.patch_fn('app.alert_plain(text)'::regprocedure, 'declare v text := btrim(p_text);', 'declare v text := btrim(p_text); d text;');
select pg_temp.patch_fn('app.alert_plain(text)'::regprocedure, $q$  if v ~ '^[a-z]+( |$)' then$q$,
  $q$  v := regexp_replace(v, '(^|[^0-9:])0([1-9]:[0-5][0-9] ?[AaPp][Mm]\M)', '\1\2', 'g');
  v := regexp_replace(v, '([0-9]:[0-5][0-9]) ?A[Mm]\M', '\1 am', 'g');
  v := regexp_replace(v, '([0-9]:[0-5][0-9]) ?P[Mm]\M', '\1 pm', 'g');
  for d in select distinct m[2] from regexp_matches(v, '(^|[ (])(20[0-9]{2}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12][0-9]|3[01]))(?=[ .,;:)]|$)', 'g') m loop
    begin v := regexp_replace(v, '(^|[ (])' || d || '(?=[ .,;:)]|$)', '\1' || to_char(d::date, 'Mon FMDD, YYYY'), 'g'); exception when others then null; end;
  end loop;
  if v ~ '^[a-z]+( |$)' then$q$);

-- 3. the insurer's last day in words
select pg_temp.patch_fn('app.insurer_days_sweep(timestamptz)'::regprocedure, $q$to_char(app.insurer_days_over(b, p_now), 'YYYY-MM-DD')$q$,
  $q$to_char(app.insurer_days_over(b, p_now), 'Dy, Mon FMDD')$q$);

-- 4. "2 hours overdue"
select pg_temp.patch_fn('app.job_ops_watch(timestamptz)'::regprocedure, $q$format('Booking %s: %s minutes overdue', r.booking_number, v_set.late_admin_minutes)$q$,
  $q$format('Booking %s: %s overdue', r.booking_number, case when v_set.late_admin_minutes = 60 then '1 hour' when v_set.late_admin_minutes % 60 = 0 then v_set.late_admin_minutes / 60 || ' hours'
        else v_set.late_admin_minutes || ' minutes' end)$q$);

-- 5. what a caller said, or we answered, keeps its own last full stop
create function app.quoted(p_text text) returns text language sql immutable set search_path = pg_catalog as $$
  select '"' || btrim(p_text) || '"' || case when btrim(p_text) ~ '[.!?]$' then '' else '.' end
$$;
revoke all on function app.quoted(text) from public, anon, authenticated;
grant execute on function app.quoted(text) to service_role;
comment on function app.quoted(text) is 'Somebody''s words in quotes, with one full stop (REQ-1529, 7994).';
select pg_temp.patch_fn(p.oid::regprocedure, $q$format('Voicemail: "%s".', left(btrim(a.voicemail_text), 600))$q$, $q$'Voicemail: ' || app.quoted(left(btrim(a.voicemail_text), 600))$q$),
       pg_temp.patch_fn(p.oid::regprocedure, $q$format('Our automatic reply: "%s".', left(m.answer, 500))$q$, $q$'Our automatic reply: ' || app.quoted(left(m.answer, 500))$q$)
  from pg_proc p where p.proname = 'missed_call_person' and p.pronamespace = 'app'::regnamespace;

-- 6. the "offer an extension" To do ends with its lead
select pg_temp.patch_fn('app.job_expiring_booking_leads(timestamptz)'::regprocedure, $q$  delete from lead_claims c using leads l$q$,
  $q$  update tasks t set status = 'done', completed_at = p_now, completion_note = coalesce(nullif(btrim(l.closed_reason), ''), 'Its lead was handled')
    from leads l
   where t.task_type = 'expiring_booking_lead' and t.status in ('open', 'in_progress', 'waiting') and t.related_table = 'leads' and t.related_id = l.id
     and l.source = 'expiring_booking' and l.handled_at is not null;
  delete from lead_claims c using leads l$q$);
