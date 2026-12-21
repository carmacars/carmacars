-- 5630 (R50 hotfix 2, REQ-617): the Finance ticket and 407 workflow.
-- The owner (Nov 8, Dec 1): "make it extremely easy for the finance staff to find tickets owed from every single city or
-- jurisdiction using buttons for each jurisdiction's ticket checker website, and having our RIN easily visible and
-- copyable ... if a ticket or 407 statement doesn't line up with any booking, then it has to be flagged to admin urgently."
-- 1010 built the two-step deposit review, the Monday, Wednesday and Friday sweep and the list of ticket places. This adds:
--   1. Each ticket place opens its pay or lookup page (1010 sent nine of them to the city's home page). New places: Toronto
--      cameras, Milton, Newmarket. A place an Admin changed keeps the Admin's link. Open reviews get the new links.
--   2. The 407 link opens the 407 ETR account sign-in (statements are downloaded there), not the home page.
--   3. The deposit reviews list and one booking's review also give the company RIN (Program settings, company_rin) and the
--      date of the next sweep (app.drr_next_sweep), so the page shows "Next check" and a Copy RIN button.
--   4. A toll or ticket that matches no booking, staff move or owner use raises an urgent Admin To do at once
--      (toll_no_booking). An urgent To do emails the Admin at once (5051). Matching the notice closes it.
-- No applied migration is edited: functions are wrapped (_pre5630) or patched (the patch refuses when its text is missing).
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
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '5630: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ 1. the ticket places
-- key, the 1010 link (changed only when still that link), the new link
create temp table req617_links (key text primary key, old_url text, new_url text) on commit drop;
insert into req617_links values
  ('brampton', 'https://www.brampton.ca/EN/residents/Parking/Pages/Parking-Ticket-Payment-FAQ.aspx', 'https://www.brampton.ca/EN/residents/Parking/Pages/AMPS-Payment.aspx'),
  ('vaughan', 'https://www.vaughan.ca/', 'https://www.vaughan.ca/residential/roads-and-traffic/parking/penalty-appeals-and-payments'),
  ('richmond_hill', 'https://www.richmondhill.ca/', 'https://www.richmondhill.ca/en/living-here/pay-parking-or-bylaw-ticket-penalty-notice.aspx'),
  ('oakville', 'https://www.oakville.ca/', 'https://oakville.ca/transportation-roads/parking/parking-tickets/pay-a-ticket'),
  ('burlington', 'https://www.burlington.ca/', 'https://www.burlington.ca/en/roads-parking-and-traffic/paying-a-parking-ticket.aspx'),
  ('hamilton', 'https://www.hamilton.ca/', 'https://hamilton.ca/pay-your-ticket'),
  ('pickering', 'https://www.pickering.ca/', 'https://pickering.ca/en/city-hall/payparkingtickets.aspx'),
  ('whitby', 'https://www.whitby.ca/', 'https://www.whitby.ca/en/town-hall/parking-tickets.aspx'),
  ('oshawa', 'https://www.oshawa.ca/', 'https://www.oshawa.ca/en/city-hall/tickets-and-fines.aspx'),
  ('barrie', 'https://www.barrie.ca/', 'https://www.barrie.ca/node/614'),
  ('peel_cameras', 'https://www.peelregion.ca/', 'https://peelregion.ca/transportation/road-safety-traffic-flow/automated-speed-enforcement-program'),
  ('york_cameras', 'https://www.york.ca/', 'https://york.ca/node/67131');
create temp table req617_new (o integer, place jsonb) on commit drop;
insert into req617_new values
  (1, '{"key": "toronto_cameras", "name": "Toronto cameras (speed and red light)", "url": "https://www.toronto.ca/services-payments/tickets-fines-penalties/automated-speed-enforcement-penalties/pay-automated-speed-enforcement-penalties/"}'),
  (2, '{"key": "milton", "name": "Milton", "url": "https://milton.ca/en/living-in-milton/pay-your-ticket.aspx"}'),
  (3, '{"key": "newmarket", "name": "Newmarket", "url": "https://www.newmarket.ca/node/1072"}');

create function pg_temp.req617_places(p jsonb) returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(case when l.key is not null and x.pl ->> 'url' = l.old_url then jsonb_set(x.pl, '{url}', to_jsonb(l.new_url)) else x.pl end order by x.o), '[]'::jsonb)
         || coalesce((select jsonb_agg(n.place order by n.o) from req617_new n
                       where not exists (select 1 from jsonb_array_elements(p) e where e ->> 'key' = n.place ->> 'key')), '[]'::jsonb)
    from jsonb_array_elements(p) with ordinality x(pl, o) left join req617_links l on l.key = x.pl ->> 'key'
$$;

update program_settings set deposit_review_ticket_places = pg_temp.req617_places(deposit_review_ticket_places);
update deposit_reviews set places = pg_temp.req617_places(places) where finance_done_at is null;
do $$
begin
  execute format('alter table program_settings alter column deposit_review_ticket_places set default %L::jsonb',
    pg_temp.req617_places((select replace(substring(column_default from '^''(.*)''::jsonb$'), '''''', '''') from information_schema.columns
                            where table_schema = 'public' and table_name = 'program_settings' and column_name = 'deposit_review_ticket_places')::jsonb));
exception when others then
  -- the default is an expression psql cannot read back as jsonb: the rows above already carry the links
  raise notice '5630: the ticket places default was kept (%)', sqlerrm;
end $$;

-- ================================================================ 2. the 407 link: the account sign-in, where statements download
update program_settings set deposit_review_toll_url = 'https://www.407etr.com/myaccount/auth/login?locale=en' where deposit_review_toll_url = 'https://www.407etr.com/';
alter table program_settings alter column deposit_review_toll_url set default 'https://www.407etr.com/myaccount/auth/login?locale=en';
comment on column program_settings.deposit_review_toll_url is 'Deposit review (1010, 5630): the 407 ETR account sign-in, where Finance checks a plate''s trips and downloads the statements.';

-- ================================================================ 3. the next sweep and the RIN on the pages
create or replace function app.drr_next_sweep(p_now timestamptz default now()) returns date
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  s program_settings := app.settings();
  v_today date := app.local_date(p_now);
  v_day date;
begin
  if not coalesce(s.deposit_review_required, false) then return null; end if;
  for i in 0..7 loop
    v_day := v_today + i;
    if (array['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'])[extract(isodow from v_day)::integer] = any (string_to_array(s.deposit_review_sweep_days, ','))
       and not exists (select 1 from deposit_review_sweeps w where w.run_on = v_day) then
      return v_day;
    end if;
  end loop;
  return null;
end $$;
comment on function app.drr_next_sweep(timestamptz) is 'REQ-617 (5630): the next day of the tolls and tickets sweep (today when today is a sweep day not yet swept).';
revoke all on function app.drr_next_sweep(timestamptz) from public, anon, authenticated;
grant execute on function app.drr_next_sweep(timestamptz) to service_role;

alter function app.drr_list(uuid, jsonb) rename to drr_list_pre5630;
create function app.drr_list(p_user uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  return app.drr_list_pre5630(p_user, p) || jsonb_build_object('rin', case when app.user_runs_finance(p_user) then nullif(btrim(coalesce((app.settings()).company_rin, '')), '') end, 'next_sweep_on', app.drr_next_sweep(now()));
end $$;
select pg_temp.copy_grants('app.drr_list(uuid, jsonb)'::regprocedure, 'app.drr_list_pre5630(uuid, jsonb)'::regprocedure);

alter function app.drr_view(uuid, jsonb) rename to drr_view_pre5630;
create function app.drr_view(p_user uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  -- the RIN is for Finance and the Admins (Fleet opens the same review)
  return app.drr_view_pre5630(p_user, p) || jsonb_build_object('rin', case when app.user_runs_finance(p_user) then nullif(btrim(coalesce((app.settings()).company_rin, '')), '') end);
end $$;
select pg_temp.copy_grants('app.drr_view(uuid, jsonb)'::regprocedure, 'app.drr_view_pre5630(uuid, jsonb)'::regprocedure);

-- ================================================================ 4. no booking: an urgent Admin To do at once
insert into task_rules (task_type, queue, title, priority, due_kind, due_amount, procedure_no, completion_rule, description) values
  ('toll_no_booking', 'admin', 'A toll or ticket matches no booking', 'urgent', 'business_days', 1, 11, null,
   'Nobody had the car on record at that time (no rental, staff move or owner use). Find who had it and match it, or dispute or close the notice.')
on conflict (task_type) do nothing;

alter function app.run_toll_match(uuid, uuid) rename to run_toll_match_pre5630;
create function app.run_toll_match(p_ticket uuid, p_by uuid default null) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  m jsonb := app.run_toll_match_pre5630(p_ticket, p_by);
  t toll_tickets;
begin
  select * into t from toll_tickets where id = p_ticket;
  if t.status = 'logged' and coalesce(m ->> 'decision', '') not in ('auto', 'conflict', 'review') then
    perform app.raise_task(p_type => 'toll_no_booking', p_queue => 'admin',
        p_title => left(format('Urgent: %s for plate %s on %s matches no booking', case when t.kind = 'toll_invoice' then 'A toll' else 'A ticket' end,
                               coalesce(t.plate, 'unknown'), to_char(t.occurred_at at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI')), 200),
        p_detail => left(case when t.vehicle_id is null then 'No car of ours has this plate (or transponder) on that date: check the notice' else coalesce(m ->> 'reason', 'Nobody had the car on record at that time') end, 2000), p_vehicle => t.vehicle_id,
        p_related_table => 'toll_tickets', p_related_id => p_ticket, p_dedupe => 'toll_no_booking:' || p_ticket, p_created_by => p_by);
  end if;
  return m;
end $$;
select pg_temp.copy_grants('app.run_toll_match(uuid, uuid)'::regprocedure, 'app.run_toll_match_pre5630(uuid, uuid)'::regprocedure);

select pg_temp.patch_fn('app.apply_toll_match(uuid, jsonb, uuid, text, text)'::regprocedure,
  $o$task_type in ('match_toll', 'review_toll_match', 'toll_unmatched', 'toll_two_rentals')$o$,
  $n$task_type in ('match_toll', 'review_toll_match', 'toll_unmatched', 'toll_two_rentals', 'toll_no_booking')$n$);
