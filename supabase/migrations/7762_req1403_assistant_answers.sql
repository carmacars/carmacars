-- 7762 (REQ-1403, the owner Dec 25 2026): the staff assistant answers real staff questions. Three parts:
--   1. app.assistant_look: the facts the assistant could not read before: pickups and returns of any dates, everything about one
--      booking or one car, who works on a day, the colour of each car, and the guide sections that answer a how-to question.
--      Each kind checks the person's portal and function first, and shows no more than that portal's own screens do: a booking is
--      read through app.va_booking (the staff booking page), so Sales gets its own customers only and Fleet a first name and no money.
--   2. assistant_questions: each question and how it was answered, kept 90 days, for Admins only: the gaps show there.
--   3. The door (in place, 7050): ops_read assistant_look, ops_do assistant_log.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7762: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ 1. the questions
create table public.assistant_questions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  portal text not null check (portal in ('admin', 'va', 'field')),
  fn text,
  question text not null check (length(question) between 1 and 1000),
  tools text[] not null default '{}',
  answered boolean not null,
  by_code boolean not null,
  ms integer,
  created_at timestamptz not null default now()
);
create index assistant_questions_at_idx on public.assistant_questions (created_at desc);
create index assistant_questions_user_idx on public.assistant_questions (user_id);
alter table public.assistant_questions enable row level security;
create policy admin_all on public.assistant_questions for select to authenticated using (app.is_admin());
revoke all on public.assistant_questions from public, anon, authenticated;
grant select on public.assistant_questions to authenticated;
grant all on public.assistant_questions to service_role;
comment on table public.assistant_questions is '7762: what staff asked the assistant and whether it had an answer. Admins only, 90 days';

create function app.assistant_log(p_user uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  w jsonb := app.assistant_who(p_user, coalesce(p ->> 'portal', ''));
  -- no email, phone, licence number or long number is kept; of a change (an offer with a birth date and a licence) no number at all
  v_q text := regexp_replace(regexp_replace(left(btrim(coalesce(p ->> 'question', '')), 1000), '[^\s@]+@[^\s@]+', '[email]', 'g'),
                             '\m[A-Za-z]?\d([\s().-]*\d){6,}', '[number]', 'g');
begin
  if coalesce((p ->> 'change')::boolean, false) then v_q := regexp_replace(v_q, '\d+', '#', 'g'); end if;
  if v_q = '' then return jsonb_build_object('ok', false); end if;
  insert into assistant_questions (user_id, portal, fn, question, tools, answered, by_code, ms)
  values (p_user, w ->> 'portal', w ->> 'fn', left(v_q, 1000),
          coalesce((select array_agg(left(t, 40)) from jsonb_array_elements_text(case when jsonb_typeof(p -> 'tools') = 'array' then p -> 'tools' else '[]'::jsonb end) t), '{}'),
          coalesce((p ->> 'answered')::boolean, false), coalesce((p ->> 'by_code')::boolean, false), least((p ->> 'ms')::numeric, 600000)::integer);
  delete from assistant_questions where created_at < now() - interval '90 days';
  return jsonb_build_object('ok', true);
end $$;

-- ================================================================ 2. the facts
create function app.assistant_look(p_user uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  w jsonb := app.assistant_who(p_user, coalesce(p ->> 'portal', ''));
  v_portal text := w ->> 'portal';
  v_fn text := w ->> 'fn';
  v_kind text := coalesce(p ->> 'kind', '');
  v_admin boolean := v_portal = 'admin';
  v_full boolean := v_portal = 'admin' or v_fn in ('cs', 'sales', 'finance');
  v_money boolean := v_portal = 'admin' or v_fn in ('cs', 'finance');
  q text := left(btrim(coalesce(p ->> 'q', '')), 200);
  n text := upper(regexp_replace(q, '[^A-Za-z0-9]', '', 'g'));
  l text := '%' || replace(replace(replace(lower(q), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  v_from timestamptz;
  v_to timestamptz;
  b bookings;
  v jsonb;
  -- Sales and field staff see what Bookings now shows them (cars out, and going out within 72 hours) and their own customers or jobs
  v_near boolean := v_portal = 'field' or coalesce(v_fn, '') = 'sales';
  v_books boolean := v_portal <> 'va' or coalesce(v_fn, '') in ('cs', 'sales', 'finance', 'fleet');
begin
  if v_kind in ('schedule', 'booking') and not v_books then
    raise exception 'Bookings are for customer service, sales, finance and fleet' using errcode = '42501';
  end if;
  if v_kind in ('team', 'questions') and not v_admin then raise exception 'Only an Admin sees that' using errcode = '42501'; end if;

  if v_kind = 'schedule' then
    v_from := app.local_midnight(coalesce(nullif(p ->> 'from', '')::date, app.today()));
    v_to := app.local_midnight(coalesce(nullif(p ->> 'to', '')::date, (p ->> 'from')::date, app.today()) + 1);
    if v_to <= v_from or v_to > v_from + interval '63 days' then raise exception 'Ask for two months or less' using errcode = '22023'; end if;
    with x as (
      select bk.*, 'pickup' as side, bk.pickup_at as at, bk.handed_over_at is not null or bk.status in ('on_rent', 'returned', 'closed') as done
        from bookings bk where bk.pickup_at >= v_from and bk.pickup_at < v_to and bk.status in ('pending_payment', 'confirmed', 'on_rent', 'returned', 'closed')
      union all
      select bk.*, 'return', bk.return_at, bk.checked_in_at is not null or bk.status in ('returned', 'closed')
        from bookings bk where bk.return_at >= v_from and bk.return_at < v_to and bk.status in ('confirmed', 'on_rent', 'returned', 'closed')
    ), y as (
      select x.*, count(*) over (partition by x.side) as total, row_number() over (partition by x.side order by x.at, x.id) as nr
        from x where not x.is_test and not coalesce(x.is_placeholder, false) and not app.booking_is_placeholder(x.id)
         and (not v_near or x.status = 'on_rent' or (x.status = 'confirmed' and x.pickup_at <= now() + interval '72 hours' and x.return_at > now())
              or (v_portal = 'va' and (x.sales_staff_id = p_user or x.status = 'pending_payment'))
              or (v_portal = 'field' and exists (select 1 from field_jobs j where j.booking_id = x.id and j.assigned_to = p_user and j.status <> 'cancelled')))
    )
    select jsonb_build_object('near', v_near, 'pickups', coalesce(max(y.total) filter (where y.side = 'pickup'), 0), 'returns', coalesce(max(y.total) filter (where y.side = 'return'), 0),
             'rows', coalesce(jsonb_agg(jsonb_build_object('side', y.side, 'at', y.at, 'booking_number', y.booking_number, 'status', y.status, 'done', y.done,
               'late', y.side = 'return' and y.status = 'on_rent' and y.return_at < now(),
               'renter', case when v_full then r.legal_name else split_part(btrim(coalesce(r.legal_name, '')), ' ', 1) end,
               'car', app.vehicle_name(y.vehicle_id), 'plate', vh.plate,
               'how', case when (case y.side when 'pickup' then y.pickup_method else y.return_method end) = 'delivered' then 'delivery' end,
               'needs', case when y.side = 'pickup' and y.status = 'confirmed' and not y.done and v_portal <> 'field' then app.pickup_needs(y.id) end,
               'staff', (select string_agg(distinct app.staff_display_name(j.assigned_to), ', ') from field_jobs j
                          where j.booking_id = y.id and j.status <> 'cancelled' and j.assigned_to is not null
                            and j.kind = any (case y.side when 'pickup' then array['handover', 'delivery'] else array['return_check_in', 'pickup_from_renter'] end)))
               order by y.at) filter (where y.nr <= 40), '[]'::jsonb))
      into v from y left join renters r on r.id = y.renter_id left join vehicles vh on vh.id = y.vehicle_id;
    return v;

  elsif v_kind = 'booking' then
    select * into b from bookings bk where bk.booking_number = upper(q)
       or (length(n) >= 4 and upper(regexp_replace(bk.booking_number, '[^A-Za-z0-9]', '', 'g')) in (n, 'CC' || n)) limit 1;
    if b.id is null then return jsonb_build_object('found', false); end if;
    if v_portal = 'field' and not exists (select 1 from field_jobs j where j.booking_id = b.id and j.assigned_to = p_user and j.status <> 'cancelled') then
      raise exception 'Field staff see the bookings of their own jobs' using errcode = '42501';
    end if;
    -- the staff booking page decides: it refuses what this function may not open
    if v_portal = 'va' and app.va_booking(p_user, v_fn, jsonb_build_object('number', b.booking_number)) is null then return jsonb_build_object('found', false); end if;
    return (select jsonb_strip_nulls(jsonb_build_object('found', true, 'booking_number', b.booking_number, 'status', b.status, 'type', b.booking_type,
        'renter', case when v_full then r.legal_name else split_part(btrim(coalesce(r.legal_name, '')), ' ', 1) end,
        'phone', case when v_full then r.mobile end, 'email', case when v_full then r.email end,
        'car', app.vehicle_name(b.vehicle_id), 'plate', vh.plate, 'vehicle_id', b.vehicle_id,
        'pickup_at', b.pickup_at, 'return_at', b.return_at, 'handed_over_at', b.handed_over_at, 'checked_in_at', b.checked_in_at,
        'late', b.status = 'on_rent' and b.return_at < now(),
        'pickup_place', b.pickup_place, 'return_place', b.return_place, 'days', b.billable_days, 'bill_to', b.bill_to,
        'signed', case when b.status in ('pending_payment', 'confirmed', 'on_rent') then (e.x ->> 'agreement')::boolean end,
        'id_verified', case when b.status in ('pending_payment', 'confirmed', 'on_rent') then (e.x ->> 'licence')::boolean end,
        'deposit_ok', case when b.status in ('pending_payment', 'confirmed', 'on_rent') then (e.x ->> 'deposit')::boolean end,
        'needs', case when b.status = 'confirmed' and v_portal <> 'field' then app.pickup_needs(b.id) end,
        'money', case when v_money then jsonb_build_object('total_cents', b.total_due_at_booking_cents, 'deposit_cents', b.deposit_cents, 'deposit_waived', b.deposit_waived_at is not null,
                   'daily_cents', b.daily_rate_cents, 'pay', case when b.status in ('cancelled', 'no_show', 'expired', 'declined')
                      -- nothing of the rental itself is still asked for
                      then (app.booking_pay_schedule(b.id) - 'schedule' - 'next') || '{"open_cents": 0}'::jsonb else app.booking_pay_schedule(b.id) - 'schedule' end, 'later_open_cents', app.booking_balance_open(b.id)) end,
        'extension', (select jsonb_build_object('status', x.status, 'to', x.new_return_at) from booking_extensions x where x.booking_id = b.id order by x.seq desc limit 1),
        'staff', (select jsonb_agg(jsonb_build_object('kind', j.kind, 'at', j.scheduled_at, 'who', app.staff_display_name(j.assigned_to), 'status', j.status) order by j.scheduled_at)
                    from field_jobs j where j.booking_id = b.id and j.status <> 'cancelled')))
      from (select app.handover_essentials(b.id) as x) e left join renters r on r.id = b.renter_id left join vehicles vh on vh.id = b.vehicle_id);

  elsif v_kind = 'car' then
    return jsonb_build_object('rows', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', c.id, 'car', app.vehicle_name(c.id), 'plate', c.plate, 'car_code', c.car_code,
        'colour', c.colour, 'class', c.class, 'status', c.status, 'odometer_km', c.odometer_km, 'listing', (select vl.status from vehicle_listings vl where vl.vehicle_id = c.id),
        'rates', (select jsonb_build_object('daily', rc.daily_rate_cents, 'weekly', rc.weekly_rate_cents, 'monthly', rc.monthly_rate_cents, 'deposit', rc.deposit_cents, 'km', rc.km_allowance_per_day)
                    from rate_cards rc where rc.vehicle_id = c.id and rc.effective_to is null order by rc.effective_from desc limit 1),
        'now', to_jsonb(o.*) - 'id', 'next', case when v_books then (select jsonb_build_object('booking_number', x.booking_number, 'pickup_at', x.pickup_at, 'return_at', x.return_at) from bookings x
                  where x.vehicle_id = c.id and x.status in ('pending_payment', 'confirmed') and x.return_at > now() and x.id is distinct from o.id and not x.is_test and not app.booking_is_placeholder(x.id)
                    and (not v_near or x.pickup_at <= now() + interval '72 hours' or x.sales_staff_id = p_user) order by x.pickup_at limit 1) end,
        'blocked', (select jsonb_build_object('reason', k.reason, 'until', k.ends_at) from vehicle_calendar_blocks k
                     where k.vehicle_id = c.id and k.removed_at is null and k.starts_at <= now() and (k.ends_at is null or k.ends_at > now()) order by k.starts_at desc limit 1),
        'on_policy', case when v_admin or v_fn = 'fleet' then c.on_fleet_policy end,
        'expiries', case when v_admin or v_fn = 'fleet' then (select jsonb_agg(jsonb_build_object('label', mr.label, 'on', vi.expires_on) order by vi.expires_on)
                      from vehicle_service_items vi join app.maint_rules(c.id) mr on mr.code = vi.item_code where vi.vehicle_id = c.id and mr.kind = 'expiry' and vi.expires_on is not null) end)))
      from (select vh.* from vehicles vh
             where vh.status not in ('exited', 'declined') and vh.retired_at is null and q <> ''
               and (not exists (select 1 from regexp_split_to_table(lower(q), '\s+') t where position(t in lower(concat_ws(' ', vh.year::text, vh.make, vh.model, vh.trim, vh.colour))) = 0)
                    or (length(n) >= 3 and upper(regexp_replace(coalesce(vh.plate, ''), '[^A-Za-z0-9]', '', 'g')) = n) or vh.id = app.vehicle_by_code(q))
             order by vh.is_sample, vh.make, vh.model, vh.id limit 6) c
      -- who has it, as Bookings now counts it (app.fleet_board): on rent, or its pickup time passed with no check-in recorded and no later rental since
      left join lateral (select x.id, x.booking_number, case when v_full then r.legal_name else split_part(btrim(coalesce(r.legal_name, '')), ' ', 1) end as renter,
                x.return_at as back, x.return_at < now() as late, x.status = 'confirmed' as unrecorded
           from bookings x left join renters r on r.id = x.renter_id
          where v_books and x.vehicle_id = c.id and not x.is_test and not app.booking_is_placeholder(x.id)
            and (x.status = 'on_rent' or (x.status = 'confirmed' and x.pickup_at <= now() and x.handed_over_at is null
                 and not exists (select 1 from condition_reports k where k.booking_id = x.id and k.kind = 'pickup' and k.completed_at is not null)
                 and not (x.return_at < now() and exists (select 1 from bookings n where n.vehicle_id = x.vehicle_id and n.id <> x.id and not n.is_placeholder
                            and n.pickup_at >= x.return_at - interval '1 hour' and n.pickup_at <= now() and n.status in ('confirmed', 'on_rent', 'returned', 'closed')))))
          order by x.status = 'on_rent' desc, x.pickup_at desc limit 1) o on true), '[]'::jsonb));

  elsif v_kind = 'colours' then
    return jsonb_build_object('rows', coalesce((select jsonb_object_agg(vh.id, lower(vh.colour)) from vehicles vh where vh.retired_at is null and vh.colour is not null and vh.status not in ('exited', 'declined')), '{}'::jsonb));

  elsif v_kind = 'team' then
    return jsonb_build_object('now', app.working_now(), 'rows', coalesce((select jsonb_agg(z.j order by z.at, z.j ->> 'name') from (
        select s.starts_at as at, jsonb_build_object('name', app.staff_display_name(sp.user_id), 'role', s.function, 'from', s.starts_at, 'to', s.ends_at) as j
          from staff_profiles sp join users u on u.id = sp.user_id and u.status = 'active'
          cross join lateral app.staff_shifts_on(sp.user_id, coalesce(nullif(p ->> 'day', '')::date, app.today())) s
         where sp.is_active and not app.staff_is_test(sp.user_id)
        union all
        select fs.starts_at, jsonb_build_object('name', app.staff_display_name(fp.staff_id), 'role', 'field', 'from', fs.starts_at, 'to', fs.ends_at)
          from field_shift_plans fp join field_shift_slots fs on fs.id = fp.slot_id
         where fp.cancelled_at is null and fs.cancelled_at is null and fs.published_at is not null
           and app.local_date(fs.starts_at) = coalesce(nullif(p ->> 'day', '')::date, app.today())) z), '[]'::jsonb));

  elsif v_kind = 'guide' then
    -- the parts of this portal's guide (cut at each "## ") that answer the question: a word few parts hold counts more, in the heading most
    return jsonb_build_object('rows', (
      with part as (
        select s.slug, s.published_title as chapter, coalesce(nullif(btrim(substring(t.x from '^## ([^\n]+)')), ''), s.published_title) as head,
               regexp_replace(t.x, '^## [^\n]+\n*', '') as body
          from guide_sections s cross join lateral regexp_split_to_table(s.published_md, E'\\n(?=## )') as t(x)
         where s.portal = v_portal and s.published_md is not null and not coalesce(s.published_hidden, false)
      ), vec as (select part.*, to_tsvector('english', head) as hv, to_tsvector('english', head || ' ' || body) as bv from part
      ), word as (select distinct plainto_tsquery('english', t) as tq from regexp_split_to_table(lower(q), '[^a-z0-9]+') t where length(t) > 2 and length(to_tsvector('english', t)) > 0
      ), weight as (select word.tq, ln((select count(*) from vec) / (1.0 + (select count(*) from vec where bv @@ word.tq))) + 0.2 as idf from word
      ), hit as (
        select vec.slug, vec.chapter, vec.head, vec.body, sum(weight.idf * (case when vec.hv @@ weight.tq then 2.5 else 1 end)) as score,
               sum(weight.idf) as covered from vec join weight on vec.bv @@ weight.tq group by 1, 2, 3, 4)
      select coalesce(jsonb_agg(jsonb_build_object('slug', g.slug, 'chapter', g.chapter, 'title', g.head, 'text', left(g.body, 1800)) order by g.score desc, g.slug, g.head), '[]'::jsonb)
        from (select * from hit where covered * 2 >= (select sum(idf) from weight) order by score desc, slug, head limit 5) g));

  elsif v_kind = 'questions' then
    return jsonb_build_object('asked', (select count(*) from assistant_questions where created_at > now() - interval '30 days'),
      'answered', (select count(*) from assistant_questions where created_at > now() - interval '30 days' and answered),
      'rows', coalesce((select jsonb_agg(jsonb_build_object('question', x.question, 'at', x.created_at, 'portal', x.portal, 'fn', x.fn) order by x.created_at desc) from (
        select * from assistant_questions where not answered and created_at > now() - interval '30 days' order by created_at desc limit 20) x), '[]'::jsonb));
  end if;
  raise exception 'Unknown look' using errcode = '22023';
end $$;

revoke all on function app.assistant_log(uuid, jsonb), app.assistant_look(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.assistant_log(uuid, jsonb), app.assistant_look(uuid, jsonb) to service_role;

-- ================================================================ 3. the door, in place (7050)
select pg_temp.patch_fn('app.door(uuid, text, text, text, jsonb)'::regprocedure, E'AS $function$\nbegin\n', E'AS $function$\nbegin\n' ||
$b$  if (p_call = 'ops_read' and p_name = 'assistant_look') or (p_call = 'ops_do' and p_name = 'assistant_log') then
    if coalesce(p, '{}'::jsonb) ? '_va' then perform set_config('app.va_active', coalesce(p ->> '_va', ''), true); end if;
    perform app.door_begin(p_user, p_aal);
    -- as door_pre1154, which this answers before
    if app.staff_is_member(p_user) and not app.staff_fully_onboarded(p_user) then raise exception 'Finish your onboarding first' using errcode = '42501'; end if;
    return case p_name when 'assistant_look' then app.assistant_look(p_user, coalesce(p, '{}'::jsonb) - '_va') else app.assistant_log(p_user, coalesce(p, '{}'::jsonb) - '_va') end;
  end if;
$b$);

-- the daily clean-up also ends the 90 days when nobody asks anything
select pg_temp.patch_fn('app.job_cron_history_purge()'::regprocedure, E'\nbegin\n', E'\nbegin\n  delete from public.assistant_questions where created_at < now() - interval ''90 days'';\n');
