-- 7901 (REQ-1495, the owner, Dec 30 2026): "make sure that there's some sort of workflow inputted so that the insurance calls are already
-- pulling out information and updating the insurance bookings when possible."
--   After each call with an insurer the customer service agent gets one item: read the call, then record what the insurer said with
--   insurer_call_record. The agent reads; this file decides. A figure is saved only when the insurer's own words hold it (the quote is
--   looked up in the transcript), the claim was named in the call, the invoice is still a draft and nobody recorded something newer.
--   Everything else becomes one To do for the call. The call is enough: no email asks the insurer to confirm it (the owner, Dec 30, 5:18 pm:
--   "All of these things that you're telling me to do are unnecessary. Just go ahead and update the bookings.").
-- REQ-1496 (the owner, Dec 30, 5:18 pm): "You don't have to email renters their new invoices and agreements and stuff on insurance
--   replacement rentals. You just have to send it to insurance." and, 5:19 pm: "The only thing you have to update renters on the transport
--   rentals is the final date that they're authorized for." So on a rental an insurer pays for the site writes nothing to the renter about a
--   changed agreement or price, whoever changes the booking; the agent texts the new last day, once.
-- Also: an email a person sends an adjuster never names the shared login ("CarmaCars wrote to you") nor CarmaCars.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then
    raise exception '7901: the text to change is not in % exactly once: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;

-- ---------------------------------------------------------------- 1. what was read, and the last day covered
create table insurer_call_reads (
  id uuid primary key default gen_random_uuid(),
  activity_id uuid not null unique references phone_activity (id) on delete cascade,
  status text not null default 'queued' check (status in ('queued', 'recorded', 'check')),
  agent_item uuid references agent_escalations (id) on delete set null,
  heard text[] not null default '{}',            -- the bookings whose claim was named in the call
  claims jsonb not null default '{}'::jsonb,     -- booking number to what was done
  waits text[] not null default '{}',            -- the bookings its To do is still about
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now());
create index insurer_call_reads_agent_item_idx on insurer_call_reads (agent_item) where agent_item is not null;
alter table insurer_call_reads enable row level security;
create policy admin_all on insurer_call_reads for select to authenticated using (app.is_admin());
revoke all on insurer_call_reads from public, anon, authenticated;
grant select on insurer_call_reads to authenticated;
grant all on insurer_call_reads to service_role;
create trigger audit_insurer_call_reads after insert or update or delete on insurer_call_reads for each row execute function app.audit_row();
create trigger insurer_call_reads_updated before update on insurer_call_reads for each row execute function app.set_updated_at();

-- the calls before this was built were handled by hand
insert into insurer_call_reads (activity_id, status) select a.id, 'recorded' from phone_activity a where a.kind = 'call' and a.started_at > now() - interval '4 days' and a.started_at < timestamptz '2026-12-31 05:00+00';

alter table insurer_authorizations add column covered_to date;
comment on column insurer_authorizations.covered_to is 'The last day the insurer said it covers (7901); empty: counted from the days';
select pg_temp.patch_fn('app.insurer_auth_record(uuid,uuid,text,jsonb)'::regprocedure,
  'created_by, vehicle, class_code)', 'created_by, vehicle, class_code, covered_to)');
select pg_temp.patch_fn('app.insurer_auth_record(uuid,uuid,text,jsonb)'::regprocedure,
  'b.insurer_authorized_vehicle, b.insurer_authorized_class)', $n$b.insurer_authorized_vehicle, b.insurer_authorized_class, nullif(p ->> 'authorized_through', '')::date)$n$);

create function app.insurer_covered_to(b bookings) returns date
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce((select case when a.days is not distinct from b.insurer_authorized_days then a.covered_to end from insurer_authorizations a where a.booking_id = b.id order by a.seq desc limit 1),
                  greatest(b.insurer_authorized_until, (b.pickup_at at time zone 'America/Toronto')::date + b.insurer_authorized_days))
$$;
select pg_temp.patch_fn('app.insurer_auth_record(uuid,uuid,text,jsonb)'::regprocedure, $o$nullif(p ->> 'authorized_through', '')::date)$o$,
  -- the last day they said stays while the days stay
  $n$coalesce(nullif(p ->> 'authorized_through', '')::date, (select case when z.days is not distinct from b.insurer_authorized_days then z.covered_to end from insurer_authorizations z where z.booking_id = b.id order by z.seq desc limit 1)))$n$);
select pg_temp.patch_fn('app.insurer_days_over(bookings,timestamptz)'::regprocedure,
  $o$greatest(b.insurer_authorized_until,
                          (b.pickup_at at time zone 'America/Toronto')::date + b.insurer_authorized_days) as last_day) l$o$, 'app.insurer_covered_to(b) as last_day offset 0) l');   -- offset 0: looked up once a row (REQ-288)
-- the agents may tell the renter this day, also when it is before the return on the booking (REQ-1496)
select pg_temp.patch_fn('app.api_booking_row(uuid)'::regprocedure, $o$'car_still_out', app.car_still_out(p_id),$o$,
  $n$'car_still_out', app.car_still_out(p_id), 'insurer_covered_to', (select app.insurer_covered_to(b) from bookings b where b.id = p_id and b.insurer_id is not null),$n$);

-- ---------------------------------------------------------------- 2. reading words
create function app.call_words(p text) returns text
language sql immutable set search_path = public, app, pg_temp as $$
  select btrim(regexp_replace(regexp_replace(regexp_replace(lower(coalesce(p, '')), '(\d),(?=\d{3})', '\1', 'g'), '\.(?!\d)|(?<!\d)\.', ' ', 'g'), '[^a-z0-9.]+', ' ', 'g'))
$$;
-- the numbers in a sentence: 47, 19.99, 2nd, "twenty four", "the second"
create function app.call_numbers(p text) returns numeric[]
language plpgsql immutable set search_path = public, app, pg_temp as $$
declare
  c_units constant text[] := array['one','two','three','four','five','six','seven','eight','nine','ten','eleven','twelve','thirteen','fourteen','fifteen','sixteen','seventeen','eighteen','nineteen'];
  c_nth constant text[] := array['first','second','third','fourth','fifth','sixth','seventh','eighth','ninth','tenth','eleventh','twelfth','thirteenth','fourteenth','fifteenth','sixteenth','seventeenth','eighteenth','nineteenth'];
  c_tens constant text[] := array['twenty','thirty','forty','fifty','sixty','seventy','eighty','ninety'];
  w text; v_tens integer; v_n integer; o numeric[] := '{}';
begin
  foreach w in array string_to_array(app.call_words(p), ' ') loop
    v_n := coalesce(array_position(c_units, w), array_position(c_nth, w));
    if v_tens is not null then
      if v_n < 10 then o := o || (v_tens + v_n)::numeric; v_tens := null; continue; end if;
      o := o || v_tens::numeric; v_tens := null;
    end if;
    if array_position(c_tens, w) is not null then v_tens := 10 * (array_position(c_tens, w) + 1);
    elsif w = 'twentieth' then o := o || 20::numeric; elsif w = 'thirtieth' then o := o || 30::numeric;
    elsif v_n is not null then o := o || v_n::numeric;
    elsif w ~ '^\d{1,9}(\.\d{1,2})?$' then o := o || w::numeric;
    elsif w ~ '^\d{1,2}(st|nd|rd|th)$' then o := o || regexp_replace(w, '\D', '', 'g')::numeric;
    end if;
  end loop;
  return case when v_tens is null then o else o || v_tens::numeric end;
end $$;
-- the words of one side of a call ('them': the insurer), or of everybody
-- an amount is never read from a day or a number of days: "till March 28", "the 28th", "24 days"
create function app.call_no_dates(p text) returns text
language sql immutable set search_path = public, app, pg_temp as $$
  select regexp_replace(regexp_replace(app.call_words(p), '\m(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*( the)? \d{1,2}(st|nd|rd|th)?\M', ' ', 'g'), '\m((till|until|through) (the )?\d{1,2}(st|nd|rd|th)?|\d{1,2}(st|nd|rd|th)|\d{1,3} days)\M', ' ', 'g')
$$;
create function app.call_side(p_transcript jsonb, p_who text default null) returns text
language sql immutable set search_path = public, app, pg_temp as $$
  select coalesce(string_agg(app.call_words(e ->> 'text'), ' ' order by o), '')
    from jsonb_array_elements(case when jsonb_typeof(p_transcript) = 'array' then p_transcript else '[]'::jsonb end) with ordinality x(e, o)
   where p_who is null or e ->> 'who' = p_who
$$;
-- the claim was named: its number, however it was split when it was said, our booking number, or the renter's last name
create function app.insurer_claim_heard(b bookings, p_text text) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(length(c.d) >= 6 and position(c.d in t.d) > 0, false)
      or coalesce(p_text ~ ('\m' || split_part(b.booking_number, '-', 2) || '\M'), false)
      or coalesce((select length(n.w) >= 4 and (' ' || p_text || ' ') like '% ' || n.w || ' %'
                     from renters r cross join lateral (select app.call_words(regexp_replace(btrim(r.legal_name), '^.*\s', '')) as w) n where r.id = b.renter_id), false)
    from (select regexp_replace(coalesce(b.insurer_claim_number, ''), '\D', '', 'g') as d) c, (select regexp_replace(p_text, '\D', '', 'g') as d) t
$$;
-- never touched: the TD Ram whose figures the owner keeps, and the stand-in bookings
create function app.insurer_hands_off(b bookings) returns boolean
language sql stable set search_path = public, app, pg_temp as $$
  select b.booking_number in ('CC-10737', 'CC-10692') or coalesce(b.notes, '') ~* '\mdummy\M|leave this claim alone'
$$;
create function app.insurer_open_claims(p_at timestamptz default now()) returns setof bookings
language sql stable security definer set search_path = public, app, pg_temp as $$
  select b.* from bookings b
   where b.bill_to in ('insurer', 'split') and b.insurer_id is not null and not coalesce(b.is_placeholder, false) and not app.insurer_hands_off(b)
     and b.status in ('confirmed', 'on_rent', 'returned', 'closed')
     and coalesce((app.insurer_live_invoice(b.id)).status, 'draft') not in ('paid', 'written_off') and b.return_at > p_at - interval '180 days'
$$;

-- ---------------------------------------------------------------- 3. recording what the insurer said
insert into task_rules (task_type, queue, title, priority, auto_close, auto_close_note, admin_only, description) values
  ('insurer_call_check', 'admin', 'An insurer call needs a person', 'high', 'person', 'Closes by itself when a later call settles its claims (7901)',
   'an Admin makes the calls to insurers', 'Something said on a call with an insurer was unclear, or a call back is owed.');

-- one To do a call: what is added later goes in the same one
create function app.insurer_call_todo(p_call uuid, p_lines text) returns uuid
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare a phone_activity; t phone_threads; v_id uuid; v_key text := 'insurer_call:' || p_call;
begin
  if nullif(btrim(coalesce(p_lines, '')), '') is null then return null; end if;
  update tasks set detail = left(detail || E'\n' || p_lines, 6000), updated_at = now()
   where dedupe_key = v_key and status in ('open', 'in_progress', 'waiting') and position(p_lines in coalesce(detail, '')) = 0 returning id into v_id;
  if v_id is not null then return v_id; end if;
  select * into a from phone_activity where id = p_call;
  select * into t from phone_threads where id = a.thread_id;
  return app.raise_task(p_type => 'insurer_call_check',
    p_title => left(format('Insurer call of %s: check what is open', to_char(a.started_at at time zone 'America/Toronto', 'Mon FMDD, FMHH12:MI am')), 200),
    p_detail => left(format(E'Number: %s\n%s', t.number, p_lines), 6000), p_related_table => 'phone_threads', p_related_id => t.id, p_dedupe => v_key);
end $$;

create function app.insurer_call_record(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  a phone_activity;
  rd insurer_call_reads;
  b bookings;
  ii insurer_invoices;
  c jsonb; q jsonb; f record; l jsonb;
  v_them text; v_all text; v_when text; v_on date;
  v_why text[]; v_said text[]; v_figures text; v_todo text[] := '{}'; v_out jsonb := '[]'::jsonb; v_one jsonb;
  v_rate bigint; v_days integer; v_through date; v_span integer; v_amt bigint; v_total bigint; v_qty numeric;
  v_lines jsonb; v_new jsonb; v_hit boolean; v_text text; v_note text; v_upd jsonb; v_same boolean; v_has boolean; v_ok boolean; v_id uuid; v_quote text;
begin
  perform app.insurer_invoices_assert(p_by);
  select x.* into a from phone_activity x where x.id::text = p ->> 'call' and x.kind = 'call';
  if a.id is null then raise exception 'call: the id of the call, from the item or list_unmatched_comms' using errcode = 'P0002'; end if;
  if jsonb_typeof(a.transcript) is distinct from 'array' then raise exception 'This call has no transcript yet' using errcode = '23514'; end if;
  if jsonb_typeof(p -> 'claims') is distinct from 'array' then raise exception 'claims: a list, one entry for each claim talked about (empty when none was)' using errcode = '22023'; end if;
  select * into rd from insurer_call_reads where activity_id = a.id for update;
  if rd.id is null then
    if exists (select 1 from agent_roles r where r.user_id = p_by) then raise exception 'This is not a call with an insurer the site gave you' using errcode = '42501'; end if;
    insert into insurer_call_reads (activity_id) values (a.id) returning * into rd;
  end if;
  v_them := app.call_side(a.transcript, 'them');
  v_all := app.call_side(a.transcript);
  v_when := to_char(a.started_at at time zone 'America/Toronto', 'Mon FMDD, FMHH12:MI am');
  v_on := app.local_date(a.started_at);

  for c in select value from jsonb_array_elements(p -> 'claims') loop
    b := app.insurer_booking(c ->> 'booking');
    perform 1 from bookings where id = b.id for update;
    select * into b from bookings where id = b.id;
    if app.insurer_hands_off(b) then
      v_out := v_out || jsonb_build_array(jsonb_build_object('booking', b.booking_number, 'result', 'left alone', 'why', 'This rental is kept as it is'));
      continue;
    end if;
    if rd.claims ? b.booking_number then
      v_out := v_out || jsonb_build_array(jsonb_build_object('booking', b.booking_number, 'result', 'already recorded', 'why', 'This call was already recorded on it'));
      continue;
    end if;
    rd.waits := array_remove(rd.waits, b.booking_number);
    q := case when jsonb_typeof(c -> 'quotes') = 'object' then c -> 'quotes' else '{}'::jsonb end;
    v_why := '{}'; v_said := '{}'; v_new := '[]'::jsonb;
    v_rate := null; v_days := null; v_through := null; v_total := null;
    begin
      v_rate := round(nullif(c ->> 'daily_rate_cents', '')::numeric); v_days := nullif(c ->> 'days', '')::integer; v_through := nullif(c ->> 'through', '')::date;
    exception when others then raise exception '%: daily_rate_cents and days are numbers, through is a day (yyyy-mm-dd)', b.booking_number using errcode = '22023'; end;

    -- each figure stands on words of the insurer that hold it
    for f in select * from (values ('rate', 'daily_rate_cents', 'a day', '.'), ('vlf', 'vlf_cents', 'VLF a day', '\mvlf|licen[cs]'), ('winter', 'winter_cents', 'winter tires a day', 'winter|tires?\M'),
                                   ('ldw', 'ldw_cents', 'LDW a day', '\m(t&)?ldw|\mcdw|damage waiver')) x(k, field, label, line) loop
      continue when nullif(c ->> f.field, '') is null;
      v_amt := round((c ->> f.field)::numeric);
      v_quote := app.call_words(q ->> f.k);
      v_said := v_said || format('%s %s', app.fmt_money(v_amt), f.label);
      if v_quote = '' or position(' ' || v_quote || ' ' in ' ' || v_them || ' ') = 0 then v_why := v_why || format('the insurer''s words for %s are not in the call', f.label);
      elsif not (v_amt / 100.0 = any (app.call_numbers(app.call_no_dates(v_quote)))) then v_why := v_why || format('the words for %s do not say %s', f.label, app.fmt_money(v_amt));
      elsif v_quote ~ '\m(can t|cannot|cant|couldn t|won t|don t|not|unable)\M' then v_why := v_why || format('the words for %s say no', f.label);
      elsif v_amt not between (case f.k when 'rate' then 1500 else 0 end) and (case f.k when 'rate' then 40000 else 10000 end) then v_why := v_why || format('%s %s is out of range', app.fmt_money(v_amt), f.label);
      elsif f.k <> 'rate' then v_new := v_new || jsonb_build_array(jsonb_build_object('line', f.line, 'cents', v_amt,
        'name', case f.k when 'vlf' then 'VLF (vehicle licence fee)' when 'winter' then 'Winter tires' else 'LDW (loss damage waiver)' end)); end if;
    end loop;
    if v_rate is not null and b.insurer_authorized_daily_rate_cents > 0 and v_rate not between b.insurer_authorized_daily_rate_cents / 2 and b.insurer_authorized_daily_rate_cents * 3 / 2 then
      v_why := v_why || format('the rate was %s a day until now', app.fmt_money(b.insurer_authorized_daily_rate_cents));
    end if;
    if v_through is not null then
      v_quote := app.call_words(q ->> 'through');
      v_said := v_said || ('covered to ' || to_char(v_through, 'Mon FMDD, YYYY'));
      v_span := v_through - app.local_date(b.pickup_at);
      if v_quote = '' or position(' ' || v_quote || ' ' in ' ' || v_them || ' ') = 0 then v_why := v_why || 'the insurer''s words for the last day are not in the call'::text;
      elsif not (extract(day from v_through)::numeric = any (app.call_numbers(q ->> 'through')))
         or (v_quote ~ '\m(jan|feb|mar|apr|jun|jul|aug|sep|oct|nov|dec)[a-z]*' and v_quote !~ ('\m' || lower(to_char(v_through, 'Mon')))) then
        v_why := v_why || 'the words for the last day do not say that day'::text;
      elsif v_span not between 1 and 200 or v_through > v_on + 120 then v_why := v_why || 'the last day does not fit the rental'::text; end if;
      if v_days is null then v_days := greatest(v_span, 1);
      elsif v_days <> v_span and (abs(v_days - v_span) > 1 or app.call_words(q ->> 'days') = '' or position(' ' || app.call_words(q ->> 'days') || ' ' in ' ' || v_all || ' ') = 0
            or not (v_days::numeric = any (app.call_numbers(q ->> 'days')))) then
        v_why := v_why || format('%s days do not match %s to %s', v_days, to_char(app.local_date(b.pickup_at), 'Mon FMDD'), to_char(v_through, 'Mon FMDD'));
      end if;
    elsif v_days is not null and (app.call_words(q ->> 'days') = '' or position(' ' || app.call_words(q ->> 'days') || ' ' in ' ' || v_them || ' ') = 0
          or not (v_days::numeric = any (app.call_numbers(q ->> 'days'))) or v_days not between 1 and 200) then
      v_why := v_why || 'the insurer''s words for the days are not in the call'::text;
    elsif v_days is not null and (v_days < b.insurer_authorized_days or app.call_words(q ->> 'days') ~ '\m(more|extra|another|additional|further|extend|extension)\M') then
      v_why := v_why || format('%s days may be days on top of the %s they had', v_days, coalesce(b.insurer_authorized_days::text, 'days'))::text;
    end if;
    if v_days is not null then v_said := v_said || format('%s days in all', v_days); end if;
    if c ->> 'delivery_covered' = 'false' then
      v_quote := app.call_words(q ->> 'delivery');
      v_said := v_said || 'delivery not covered'::text;
      if v_quote !~ 'deliver' or v_quote !~ '\m(no|not|don t|doesn t|won t|can t|cannot)\M' or position(' ' || v_quote || ' ' in ' ' || v_all || ' ') = 0 then v_why := v_why || 'the words about delivery are not in the call'::text;
      else v_new := v_new || jsonb_build_array(jsonb_build_object('line', 'deliver', 'cents', null)); end if;
    end if;
    if nullif(c ->> 'at_fault', '') is not null then
      v_quote := app.call_words(q ->> 'at_fault');
      v_said := v_said || case c ->> 'at_fault' when 'no' then 'not at fault' when 'yes' then 'at fault' else 'fault not decided' end;
      if v_quote !~ 'fault' or position(' ' || v_quote || ' ' in ' ' || v_them || ' ') = 0 or c ->> 'at_fault' in ('yes', 'no') and (c ->> 'at_fault' = 'no') <> (v_quote ~ '\m(no|not|wasn t|isn t)\M') then v_why := v_why || 'the insurer''s words about fault are not in the call'::text; end if;
    end if;
    v_has := cardinality(v_said) > 0;
    v_figures := array_to_string(v_said, ', ');

    ii := app.insurer_live_invoice(b.id);
    v_same := v_has and (v_rate is null or v_rate is not distinct from b.insurer_authorized_daily_rate_cents) and (v_days is null or v_days is not distinct from b.insurer_authorized_days) and jsonb_array_length(v_new) = 0
              and (v_through is null or v_through is not distinct from app.insurer_covered_to(b)) and (nullif(c ->> 'at_fault', '') is null or c ->> 'at_fault' is not distinct from b.insurer_at_fault);
    if v_has and not v_same then
      if v_them = '' then v_why := array['this transcript does not say who is speaking']; end if;
      if not app.insurer_claim_heard(b, v_all) then v_why := v_why || 'the claim was not named in the call'::text; end if;
      if not b.blocks_calendar then v_why := v_why || 'the rental is kept off the calendar, so nothing is changed on it by itself'::text; end if;
      if b.status not in ('confirmed', 'on_rent', 'returned', 'closed') then v_why := v_why || format('the booking is %s', replace(b.status::text, '_', ' ')); end if;
      if ii.id is not null and ii.status <> 'draft' then v_why := v_why || format('invoice %s is already %s', ii.invoice_number, replace(ii.status, '_', ' ')); end if;
      if exists (select 1 from insurer_authorizations x where x.booking_id = b.id and x.created_at > coalesce(a.ended_at, a.started_at) and x.created_at > a.started_at) then
        v_why := v_why || 'somebody recorded an authorization after this call'::text;
      end if;
    end if;
    -- a figure that fails holds all of them; what the agent calls unclear is asked beside the figures that are clear
    v_ok := cardinality(v_why) = 0;
    if nullif(btrim(c ->> 'unclear'), '') is not null then v_why := v_why || btrim(c ->> 'unclear', ' .'); end if;

    v_one := jsonb_build_object('booking', b.booking_number, 'heard', v_figures);
    if v_has and not v_same and v_ok then
      v_note := left(format('Insurer call %s: %s. "%s"', v_when, v_figures, (select string_agg(btrim(x.value), '" "') from jsonb_each_text(q) x where btrim(x.value) <> '')), 500);
      v_upd := jsonb_strip_nulls(jsonb_build_object('booking', b.booking_number, 'authorized_days', v_days, 'authorized_daily_rate_cents', v_rate, 'authorized_through', v_through,
                 'at_fault', nullif(c ->> 'at_fault', '')));
      if v_days is not null or v_rate is not null then v_upd := v_upd || jsonb_build_object('record_authorization', true, 'authorized_on', v_on, 'authorization_note', v_note); end if;
      -- covered past the return on the booking: the return moves with it when the car is free
      if v_through > app.local_date(b.return_at) and b.status in ('confirmed', 'on_rent') then
        begin
          perform app.insurer_rental_extend(p_by, jsonb_strip_nulls(jsonb_build_object('booking', b.booking_number, 'authorized_days', v_days, 'daily_rate_cents', v_rate, 'authorized_on', v_on,
            'authorized_through', v_through, 'reason', v_note, 'return_at', (v_through + (b.return_at at time zone 'America/Toronto')::time) at time zone 'America/Toronto')));
          v_upd := v_upd - 'authorized_days' - 'authorized_daily_rate_cents' - 'authorized_through' - 'record_authorization' - 'authorized_on' - 'authorization_note';
        exception when sqlstate '23P01' or sqlstate '23514' then
          v_why := v_why || format('covered to %s, but the return on the booking stays %s (%s)', to_char(v_through, 'Mon FMDD'), to_char(app.local_date(b.return_at), 'Mon FMDD'), btrim(sqlerrm, ' .'));
        end;
      end if;
      if (select count(*) from jsonb_object_keys(v_upd)) > 1 then perform app.insurer_rental_update(p_by, v_upd); end if;
      -- the fees a day follow the rental line's days; a fee that is on the invoice changes, one that is not is added. A rental line whose rate a person typed takes the new rate.
      ii := app.insurer_live_invoice(b.id);
      if jsonb_array_length(v_new) > 0 or v_rate is not null and exists (select 1 from jsonb_array_elements(case when ii.id is null then '[]' else app.insurer_working(ii) -> 'lines' end) e
           where e ->> 'description' ilike 'Replacement rental%' and (e ->> 'rate_cents')::bigint <> v_rate) then
        if ii.id is null then v_id := app.draft_insurer_invoice(b.id, p_by); select * into ii from insurer_invoices where id = v_id; end if;
        -- the first draft words the rental as "Rental charge, booking ...", which a later change of days would not find and bill beside its own line
        select * into b from bookings where id = b.id;
        select s.covered_days into v_qty from app.booking_insurer_share(b.id) s;
        select coalesce(jsonb_agg(case when e ->> 'description' ilike 'Rental charge, booking%' and v_qty > 0 and b.insurer_authorized_daily_rate_cents * v_qty = (e ->> 'amount_cents')::numeric
                                       then jsonb_build_object('description', 'Replacement rental', 'quantity', v_qty, 'rate_cents', b.insurer_authorized_daily_rate_cents, 'taxable', coalesce(e -> 'taxable', 'true'::jsonb))
                                       when v_rate is not null and e ->> 'description' ilike 'Replacement rental%' and e ? 'rate_cents' then e - 'amount_cents' || jsonb_build_object('rate_cents', v_rate) else e end order by o), '[]'::jsonb)
          into v_lines from (select app.insurer_line_plain(x) e, o from jsonb_array_elements(app.insurer_working(ii) -> 'lines') with ordinality y(x, o)) z;
        select (e ->> 'quantity')::numeric into v_qty from jsonb_array_elements(v_lines) e where e ->> 'description' ilike 'Replacement rental%' limit 1;
        v_qty := coalesce(v_qty, v_days, b.insurer_authorized_days);
        for l in select value from jsonb_array_elements(v_new) loop
          v_hit := false;
          select coalesce(jsonb_agg(case when e ->> 'description' ~* (l ->> 'line') then jsonb_build_object('description', e -> 'description', 'quantity', v_qty, 'rate_cents', l -> 'cents', 'taxable', coalesce(e -> 'taxable', 'true'::jsonb)) else e end order by o)
                            filter (where not (e ->> 'description' ~* (l ->> 'line') and l ->> 'cents' is null)), '[]'::jsonb),
                 coalesce(bool_or(e ->> 'description' ~* (l ->> 'line')), false)
            into v_lines, v_hit from jsonb_array_elements(v_lines) with ordinality x(e, o);
          if not v_hit and l ->> 'cents' is not null then
            v_lines := v_lines || jsonb_build_array(jsonb_build_object('description', l ->> 'name', 'quantity', v_qty, 'rate_cents', l -> 'cents', 'taxable', true));
          end if;
        end loop;
        perform app.insurer_invoice_save(p_by, jsonb_build_object('booking', b.booking_number, 'lines', v_lines));
      end if;
      ii := app.insurer_live_invoice(b.id);
      v_total := case when ii.id is not null then app.insurer_lines_sum(app.insurer_working(ii) -> 'lines') + coalesce((app.insurer_working(ii) ->> 'hst_cents')::bigint, 0) end;
      v_one := v_one || jsonb_build_object('result', 'updated', 'invoice_total_cents', v_total);
      if nullif(c ->> 'stated_total_cents', '') is not null and v_total is distinct from round((c ->> 'stated_total_cents')::numeric) then
        v_why := v_why || format('the total said on the call was %s, the invoice now says %s', app.fmt_money(round((c ->> 'stated_total_cents')::numeric)::bigint), coalesce(app.fmt_money(v_total), 'nothing'));
      end if;
    elsif v_has and not v_same then v_one := v_one || jsonb_build_object('result', 'to check');
    else v_one := v_one || jsonb_build_object('result', 'noted'); end if;

    v_text := btrim(concat_ws(' ', nullif(btrim(c ->> 'note'), ''), case when v_has then 'Said: ' || v_figures || '.' end,
      case when q <> '{}'::jsonb then (select 'Their words: "' || string_agg(btrim(x.value), '" "') || '"' from jsonb_each_text(q) x where btrim(x.value) <> '') end));
    if v_text <> '' then
      perform app.insurer_note_add(p_by, jsonb_build_object('booking_number', b.booking_number, 'call_id', a.id, 'body', left(format('Insurer call %s: %s', v_when, v_text), 2000)));
    end if;
    if nullif(btrim(c ->> 'call_back'), '') is not null then
      if coalesce(b.insurer_claim_status, '') not in ('cheque_mailed', 'paid') then
        perform app.insurer_rental_update(p_by, jsonb_build_object('booking', b.booking_number, 'claim_status', 'call_back', 'claim_status_note', left(btrim(c ->> 'call_back'), 500)));
      end if;
      v_todo := v_todo || format('%s: call back. %s', b.booking_number, btrim(c ->> 'call_back'));
    end if;
    if cardinality(v_why) > 0 then
      v_todo := v_todo || (format('%s: %s.', b.booking_number, array_to_string(v_why, '; ')) || case when v_has and v_one ->> 'result' = 'to check' then ' Not saved: ' || v_figures || '. Listen to the call and enter it on the rental if it is right.' else '' end);
    end if;
    if cardinality(v_why) > 0 or nullif(btrim(c ->> 'call_back'), '') is not null then
      rd.waits := array_append(array_remove(rd.waits, b.booking_number), b.booking_number);
      v_one := v_one || jsonb_build_object('why', v_why);
    elsif v_one ->> 'result' = 'updated' or v_same or c ->> 'settled' = 'true' then
      -- this call settles what an earlier one left open on this rental; a note alone settles nothing
      update insurer_call_reads r set waits = array_remove(r.waits, b.booking_number) from phone_activity e
       where e.id = r.activity_id and e.started_at < a.started_at and b.booking_number = any (r.waits);
    end if;

    rd.claims := rd.claims || jsonb_build_object(b.booking_number, v_one || jsonb_build_object('at', now()));
    v_out := v_out || jsonb_build_array(v_one);
  end loop;

  if nullif(btrim(p ->> 'unclear'), '') is not null then
    v_todo := v_todo || btrim(p ->> 'unclear');
    rd.waits := array_append(array_remove(rd.waits, 'call'), 'call');
  end if;
  -- a claim that was named and left out of the list waits for a person
  select array_agg(h) into v_said from unnest(rd.heard) h where not rd.claims ? h;
  if cardinality(v_said) > 0 then
    v_todo := v_todo || format('Named in the call and not recorded: %s. Listen to it and update them.', array_to_string(v_said, ', '));
    rd.waits := rd.waits || array(select unnest(v_said) except select unnest(rd.waits));
  end if;
  v_id := app.insurer_call_todo(a.id, array_to_string(v_todo, E'\n'));
  update insurer_call_reads set claims = rd.claims, waits = rd.waits, status = case when cardinality(rd.waits) > 0 then 'check' else 'recorded' end where id = rd.id;
  update tasks t set status = 'done', completed_at = now(), completion_note = 'A later call settled it'
    from insurer_call_reads r
   where t.dedupe_key = 'insurer_call:' || r.activity_id and t.status in ('open', 'in_progress', 'waiting') and (r.status = 'check' or r.id = rd.id) and cardinality(r.waits) = 0;
  update insurer_call_reads set status = 'recorded' where status = 'check' and cardinality(waits) = 0;
  return jsonb_build_object('call', a.id, 'claims', v_out, 'to_do', v_id);
end $$;

-- ---------------------------------------------------------------- 4. an email to an adjuster
-- to an adjuster: never the first name of the login that sent it (the shared one reads "CarmaCars"), never the name CarmaCars
select pg_temp.patch_fn('app.ntf_payload_pre0193(text,app_events,jsonb)'::regprocedure, $o$'staff_name', coalesce($o$,
  $n$'staff_name', coalesce(case when p_event.payload ->> 'to' = 'adjuster' then 'The rentals desk' end, $n$);
select pg_temp.patch_fn('app.booking_email_send(uuid,jsonb)'::regprocedure, $o$perform app.insurer_never_email_assert(v_ins);$o$,
  $n$perform app.insurer_never_email_assert(v_ins);
    if concat_ws(' ', p ->> 'subject', p ->> 'body') ~* 'carma\s*-?\s*cars' then   -- 7901
      raise exception 'An email to an insurer is from Blind Spot Car Rental: take the name CarmaCars out' using errcode = '22023';
    end if;$n$);

-- ---------------------------------------------------------------- 5. the renter
-- a rental an insurer pays for: a new version is filed, the renter gets nothing by itself (a person can still press Send again; a driver who has not signed yet still gets the link)
select pg_temp.patch_fn('app.agreement_version_notify(uuid,boolean)'::regprocedure, $o$  n := app.agreement_version_notify_pre0910($o$,
  $n$  if not p_resend and v.status <> 'awaiting_signature' and exists (select 1 from bookings b where b.id = v.booking_id and app.booking_insurer_billed(b)) then return 0; end if;   -- 7901
  n := app.agreement_version_notify_pre0910($n$);
-- nor a changed price, fee, cover or booking
select pg_temp.patch_fn('app.outbox_insurer_never_email()'::regprocedure, $o$  if new.status not in ('queued', 'delayed', 'sending') or new.channel = 'text' then return new; end if;$o$,
  $n$  if tg_op = 'INSERT' and new.status in ('queued', 'delayed', 'sending') and new.audience = 'renter'
     and new.code in ('renter_price_changed', 'renter_winter_tire_changed', 'renter_change_applied', 'renter_coverage_switched')
     and exists (select 1 from bookings b where b.id::text = coalesce(new.booking_id::text, new.payload ->> 'booking_id') and app.booking_insurer_billed(b)
                   and (b.bill_to = 'insurer' or new.code = 'renter_price_changed')) then   -- 7901: on a split rental the renter pays for cover and fees, so those notices stay
    new.status := 'skipped';   -- never 'suppressed': notify_route texts what an email could not say
    new.status_reason := 'On a rental an insurer pays for the renter hears only the last day authorized (REQ-1496)';
    return new;
  end if;
  if new.status not in ('queued', 'delayed', 'sending') or new.channel = 'text' then return new; end if;$n$);

-- ---------------------------------------------------------------- 6. every call, by itself
alter table agent_escalations drop constraint agent_escalations_source_check;
alter table agent_escalations add constraint agent_escalations_source_check
  check (source in ('chat', 'auto_reply', 'staff', 'undo', 'inbox', 'todo', 'routine', 'whatsapp', 'etransfer', 'insurer_call'));

create function app.insurer_calls_sweep(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare x record; b bookings; v_text text; v_heard text[]; v_list text; v_id uuid; v_end date; v_was date; n integer := 0;
begin
  for x in select a.*
             from phone_activity a join phone_threads t on t.id = a.thread_id
            where a.kind = 'call' and not a.missed and a.started_at > p_now - interval '3 days' and a.started_at < p_now
              and a.ended_at is not null and coalesce(a.duration_seconds, 0) >= 45
              and not exists (select 1 from insurer_call_reads r where r.activity_id = a.id)
              -- an insurer's number, or a number nobody saved where a claim number of ours was said
              and (t.insurer_id is not null or app.insurer_number(t.number)
                   or t.match_kind = 'unknown' and num_nonnulls(t.renter_id, t.owner_id, t.lead_id, t.staff_user_id) = 0 and jsonb_typeof(a.transcript) = 'array'
                      and exists (select 1 from app.insurer_open_claims(p_now) o where length(regexp_replace(coalesce(o.insurer_claim_number, ''), '\D', '', 'g')) >= 7
                                    and position(regexp_replace(o.insurer_claim_number, '\D', '', 'g') in regexp_replace(app.call_side(a.transcript), '\D', '', 'g')) > 0))
            order by a.started_at limit 50 loop
    if jsonb_typeof(x.transcript) is distinct from 'array' or jsonb_array_length(x.transcript) = 0 then
      if x.ended_at < p_now - interval '3 hours' then
        insert into insurer_call_reads (activity_id, status, waits) values (x.id, 'check', '{call}');
        perform app.insurer_call_todo(x.id, 'The call has no transcript, so the site could not read it. Listen to it and update the rentals it was about.');
      end if;
      continue;
    end if;
    v_text := app.call_side(x.transcript);
    select coalesce(array_agg(o.booking_number) filter (where app.insurer_claim_heard(o, v_text)), '{}'),
           string_agg(format('%s, claim %s, %s, picked up %s%s', o.booking_number, coalesce(o.insurer_claim_number, 'none'), (select r.legal_name from renters r where r.id = o.renter_id),
                             app.local_date(o.pickup_at), case when app.insurer_claim_heard(o, v_text) then ' (NAMED IN THIS CALL)' else '' end), E'\n' order by app.insurer_claim_heard(o, v_text) desc, o.pickup_at desc)
      into v_heard, v_list from app.insurer_open_claims(p_now) o;
    v_id := app.agent_enqueue('cs', 'insurer_call', x.id::text, format('Read the insurer call of %s and update the rentals', to_char(x.started_at at time zone 'America/Toronto', 'Mon FMDD, FMHH12:MI am')),
      left(format(E'Follow INSURER CALLS in your brief. Call id: %s\nOur open claims:\n%s', x.id, coalesce(v_list, 'none')), 4000), null, 2);
    continue when v_id is null;   -- the agent is off: tried again until the call is three days old
    insert into insurer_call_reads (activity_id, agent_item, heard) values (x.id, v_id, v_heard);
    n := n + 1;
  end loop;
  -- the agent finished without recording a call that named a claim: a person reads it
  for x in select r.* from insurer_call_reads r join agent_escalations e on e.id = r.agent_item
            where r.status = 'queued' and e.status in ('done', 'handed_back', 'failed', 'cancelled') and r.created_at > p_now - interval '7 days' for update of r loop
    if cardinality(x.heard) > 0 then
      perform app.insurer_call_todo(x.activity_id, 'The agent did not record this call. It was about ' || array_to_string(x.heard, ', ') || '. Listen to it and update them.');
      update insurer_call_reads set status = 'check', waits = x.heard where id = x.id;
    else update insurer_call_reads set status = 'recorded' where id = x.id; end if;
  end loop;
  -- the last day changed: the renter is told once (REQ-1496)
  for x in select k as k_row, coalesce(y.covered_to, app.local_date(k.pickup_at) + y.days) as was from bookings k
             join lateral (select z.* from insurer_authorizations z where z.booking_id = k.id order by z.seq desc limit 1) z on true
             left join lateral (select w.* from insurer_authorizations w where w.booking_id = k.id and w.seq < z.seq order by w.seq desc limit 1) y on true
            where k.status = 'on_rent' and k.blocks_calendar and k.bill_to in ('insurer', 'split') and k.renter_id is not null and z.kind <> 'initial'
              and z.created_at > p_now - interval '3 days' and (z.covered_to is not null or z.created_at > timestamptz '2026-12-31 05:00+00') loop
    b := x.k_row; v_was := x.was;
    v_end := app.insurer_covered_to(b);
    continue when v_end is null or v_end < app.local_date(p_now) or v_end is not distinct from v_was or app.insurer_hands_off(b)
      or coalesce((select e.source_ref = 'end:' || b.id || ':' || v_end and (e.status not in ('failed', 'cancelled') or e.created_at > p_now - interval '1 day')
                     from agent_escalations e where e.source = 'insurer_call' and starts_with(e.source_ref, 'end:' || b.id || ':') order by e.created_at desc, e.number desc limit 1), false);
    if app.agent_enqueue('cs', 'insurer_call', 'end:' || b.id || ':' || v_end, format('Text the renter of %s the last day the insurance authorized', b.booking_number),
      format(E'Follow LAST DAY AUTHORIZED in your brief.\nBooking %s. The insurer authorized the rental to %s.', b.booking_number, to_char(v_end, 'FMDay, FMMonth FMDD, YYYY')), null, 2) is not null then n := n + 1; end if;
  end loop;
  return n;
end $$;
select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure, $o$  perform app.ticket_sweep_continue(p_now);$o$,
  $n$  perform app.ticket_sweep_continue(p_now);

  -- 7901 (REQ-1495): each call with an insurer is read; a fault here never stops the rest of the round
  begin
    perform app.insurer_calls_sweep(p_now);
  exception when others then raise warning 'insurer_calls_sweep: %', sqlerrm;
  end;$n$);

-- ---------------------------------------------------------------- 7. the connector tool
select pg_temp.patch_fn('app.api_call_pre5160(text,text,jsonb,text)'::regprocedure, $o$'insurer_invoice_send', 'insurer_money') then$o$, $n$'insurer_invoice_send', 'insurer_money', 'insurer_call_record') then$n$);
select pg_temp.patch_fn('app.api_call_pre5160(text,text,jsonb,text)'::regprocedure, $o$          else format('Record on %s: %s.'$o$,
  $n$          when 'insurer_call_record' then 'Record what the insurer said on this call: the claims under after. "updated" is saved on the rental and its draft invoice, "to check" goes on the call''s To do.'
          else format('Record on %s: %s.'$n$);
select pg_temp.patch_fn('app.insurer_tool_run(uuid,text,jsonb)'::regprocedure, $o$when 'insurer_money' then app.insurer_money(p_user, a) end;$o$,
  $n$when 'insurer_money' then app.insurer_money(p_user, a)
    when 'insurer_call_record' then app.insurer_call_record(p_user, a) end;$n$);
select pg_temp.patch_fn('app.agent_guard(text,text,boolean)'::regprocedure, E'AS $function$\ndeclare r agent_roles;\nbegin\n', E'AS $function$\ndeclare r agent_roles;\nbegin\n' ||
$n$  if p_tool = 'insurer_call_record' then   -- 7901
    select ar.* into r from api_keys k join agent_roles ar on ar.user_id = k.user_id where k.key_hash = p_hash and k.revoked_at is null limit 1;
    if r.role is not null and r.role <> 'cs' then return 'Only the customer service agent records a call with an insurer.'; end if;
  end if;
$n$);

revoke all on function app.insurer_covered_to(bookings), app.call_words(text), app.call_numbers(text), app.call_no_dates(text), app.call_side(jsonb, text), app.insurer_claim_heard(bookings, text), app.insurer_hands_off(bookings),
  app.insurer_open_claims(timestamptz), app.insurer_call_todo(uuid, text), app.insurer_call_record(uuid, jsonb),
  app.insurer_calls_sweep(timestamptz) from public, anon, authenticated;
grant execute on function app.insurer_covered_to(bookings), app.call_words(text), app.call_numbers(text), app.call_no_dates(text), app.call_side(jsonb, text), app.insurer_claim_heard(bookings, text), app.insurer_hands_off(bookings),
  app.insurer_open_claims(timestamptz), app.insurer_call_todo(uuid, text), app.insurer_call_record(uuid, jsonb),
  app.insurer_calls_sweep(timestamptz) to service_role;
