-- REQ-318 (the owner: "And website/app is still far too slow with responding"): the slow reads behind the portal pages. Measured on a
-- database with 1,150 bookings, 20,000 messages and 15,000 visits: Bookings, Calendar and the owner's Money waited for these.
--
-- 1. A rule that is asked once for each booking or car, written in SQL with its own search_path, is planned again on every
--    such call (about 1 ms each, 3,000 times for one page). The same words as plpgsql keep their plan (7791, 7937 did this for
--    the campaigns and the Messages list). Each body is taken from the live definition, so no rule or amount changes.
create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_old in d) = 0 then raise exception '% no longer contains: %', p_fn, left(p_old, 80); end if;
  execute replace(d, p_old, p_new);
end $$;

create function pg_temp.keep_plan(p_fn regprocedure) returns void language plpgsql as $$
declare
  d text := pg_get_functiondef(p_fn);
  r record; src text; b text; n text; v_casts text; v_names text;
begin
  select p.prosrc, p.proretset, p.prorettype, l.lanname, t.typtype, p.proargmodes, p.proallargtypes into r
    from pg_proc p join pg_language l on l.oid = p.prolang join pg_type t on t.oid = p.prorettype where p.oid = p_fn;
  if r.lanname <> 'sql' then return; end if;   -- another migration did it first
  src := rtrim(r.prosrc, E' \n;');
  if r.proargmodes is not null then   -- returns table (...): SQL casts each column by itself, plpgsql wants the exact type
    select string_agg(format('z.%I::%s', 'c' || i, format_type(r.proallargtypes[i], null)), ', ' order by i), string_agg(format('%I', 'c' || i), ', ' order by i)
      into v_casts, v_names from generate_subscripts(r.proargmodes, 1) i where r.proargmodes[i] in ('t', 'o');
    b := E'begin\n  return query select ' || v_casts || E' from (\n' || src || E'\n  ) z (' || v_names || E');\nend';
  elsif r.typtype = 'c' then   -- returns one row of a table
    b := E'declare\n  v_row ' || format_type(r.prorettype, null) || E';\nbegin\n  select z.* into v_row from (\n' || src || E'\n  ) z;\n  return case when found then v_row end;\nend';
  else
    b := E'begin\n  return (select * from (\n' || src || E'\n  ) z limit 1);\nend';   -- SQL gives the first row when there are more
  end if;
  b := E'\n#variable_conflict use_column\n' || b || E'\n';
  n := replace(replace(d, E'\n LANGUAGE sql\n', E'\n LANGUAGE plpgsql\n'), r.prosrc, b);
  if position(E'\n LANGUAGE plpgsql\n' in n) = 0 or position(b in n) = 0 then raise exception '% was not rewritten', p_fn; end if;
  execute n;
end $$;

select pg_temp.keep_plan(f::regprocedure) from unnest(array[
  -- what a booking has paid and owes: Bookings, a booking, Overdue, the trips that ended
  'app.booking_paid_cents(uuid)', 'app.booking_rental_paid_cents(uuid)', 'app.insurer_paid_cents(uuid)', 'app.insurer_paid_extra(uuid)',
  'app.later_lines_open(uuid)', 'app.later_money_free(uuid)', 'app.later_money_taken(uuid)', 'app.later_money_spare(uuid, uuid)',
  'app.rental_paid_over(uuid)', 'app.booking_all_in(uuid)', 'app.booking_all_in_pre2370(uuid)', 'app.card_part_paid(uuid, text)',
  -- who keeps a car and until when: Calendar, the cars available
  'app.agreed_return(uuid)', 'app.keeping_until(uuid, timestamptz)', 'app.extension_asked_until(uuid, timestamptz)', 'app.unpaid_hold_over(bookings, timestamptz)',
  -- the owner's home, cars and money
  'app.booking_counts_for_owner(bookings)', 'app.owner_period_rentals_pre2781(uuid, uuid, date)', 'app.owner_period_rentals_pre5612(uuid, uuid, date)',
  'app.standard_terms(uuid, management_mode, date)', 'app.vehicle_split_terms(uuid, date, text)',
  -- each car's cover picture, and the cars of each search page
  'app.listing_cover_shown(uuid)', 'app.seo_match_one(jsonb, jsonb)']) f;

-- 2. The time between two rentals is one number, but it was read through the whole settings row (1,000 columns), for each car
--    and booking: 2,600 times for the Calendar's list of available cars. Now only that number is read, by the same rule (app.settings_now).
select pg_temp.patch_fn('app.turnaround_minutes(uuid)'::regprocedure, '(select x.turnaround_buffer_minutes from app.settings_now() x)',
  $q$(select x.turnaround_buffer_minutes from program_settings x where x.effective_from <= (now() at time zone 'America/Toronto')::date order by x.effective_from desc limit 1)$q$);

-- 3. The Calendar's list of available cars worked out "is this car available" again at each of the places that use the answer: once is enough
select pg_temp.patch_fn('app.fleet_availability(uuid, jsonb)'::regprocedure, 'and b.return_at > v_from) as free) ok', 'and b.return_at > v_from) as free offset 0) ok');

-- 4. "The same lead twice" is asked for each of the 50 leads on the Leads page. Its phone search read every lead each time: the
--    index on the phone covers only the leads that have one, and the search did not say so (a lead without a phone never matched)
select pg_temp.patch_fn('app.lead_duplicates(leads)'::regprocedure, 'and app.phone_key(x.phone) = app.phone_key(l.phone)', 'and x.phone is not null and app.phone_key(x.phone) = app.phone_key(l.phone)');

-- 5. "Did this person try to call the lead", also for each of those 50 leads: every call and text in the book was read each
--    time (an index on who called exists, and the words "sent by, or else the staff person" cannot use it), and the number was put in
--    its full form again for every call the person ever made.
select pg_temp.patch_fn('app.call_attempted(uuid, uuid, uuid, text, timestamptz)'::regprocedure, 'app.phone_e164(p_number)', '(select app.phone_e164(p_number))');
select pg_temp.patch_fn('app.call_attempted(uuid, uuid, uuid, text, timestamptz)'::regprocedure, 'and coalesce(a.sent_by, a.staff_user_id) = p_by',
  'and (a.sent_by = p_by or a.staff_user_id = p_by) and coalesce(a.sent_by, a.staff_user_id) = p_by');
select pg_temp.keep_plan('app.call_attempted(uuid, uuid, uuid, text, timestamptz)'::regprocedure);
