-- 7842 (REQ-1454, Dec 26 2026: one whole rental walked through as every staff role).
--   1. A return closes an extension nobody paid and its pay link at once. Both waited for the old return time, so after an early return the
--      renter could still pay for days they never had.
--   2. One tap signs the deposit review items where the site has the reading and found nothing. Fleet and then Finance still both sign
--      (REQ-616). Damage, a missing reading, the add-ons and, for Finance, the tickets and the tolls stay one by one: a person looks.
--      The ticket places searched only with a ticket number are recorded as that in one press, never as "None found".
--      Fleet's last signature also closes the photo review of the same return, so the statement can be issued.
--   3. An e-Transfer to confirm is on the To do of a Finance person only when their limit lets them confirm it.
--   4. "New here? Read the guide" closed in one portal stays closed in the others.
-- No message is sent and no money moves.
create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text, p_n integer default 1) returns void language plpgsql as $$
declare
  d text := pg_get_functiondef(p_fn);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> p_n then raise exception '7842: "%" is not % time(s) in %', p_old, p_n, p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;

-- ---------------------------------------------------------------- 1. the unpaid extension ends with the return
create function app.extensions_close_at_return(p_booking uuid) returns integer
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare
  e booking_extensions;
  n integer := 0;
begin
  for e in update booking_extensions set status = 'lapsed' where booking_id = p_booking and status in ('requested', 'approved') returning * loop
    n := n + 1;
    perform app.log_booking_event(p_booking, 'extension', null, null, null,
      format('Extension %s to %s closed: the car is back and it was not paid', e.seq, app.fmt_at(e.new_return_at)), null, 'system',
      jsonb_build_object('extension_id', e.id, 'step', 'closed_at_return'));
  end loop;
  if n > 0 then
    perform app.extension_links_close(p_booking);
    perform app.resolve_tasks(array['review_extension'], p_booking, null, 'The car is back');
  end if;
  return n;
end $$;
revoke all on function app.extensions_close_at_return(uuid) from public, anon, authenticated;
grant execute on function app.extensions_close_at_return(uuid) to service_role;

create function app.booking_returned_extensions() returns trigger
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
begin
  perform app.extensions_close_at_return(new.id);
  return null;
exception when others then
  -- a return is never refused over this: the 15 minute job closes what is left
  raise warning 'extensions of booking % not closed at the return: %', new.booking_number, sqlerrm;
  return null;
end $$;
revoke all on function app.booking_returned_extensions() from public, anon, authenticated;
grant execute on function app.booking_returned_extensions() to service_role;
create trigger bookings_returned_extensions after update of status on bookings for each row
  when (new.status in ('returned', 'closed') and old.status is distinct from new.status) execute function app.booking_returned_extensions();

-- the 15 minute job closes those of cars already back (before this migration)
select pg_temp.patch_fn('app.lapse_extensions(timestamptz)', $o$e.status in ('requested', 'approved') and e.previous_return_at <= p_now
     and (e.new_return_at <= p_now or b.return_at <> e.previous_return_at or not app.booking_still_out(b, p_now));
  get diagnostics n = row_count;$o$, $n$e.status in ('requested', 'approved')
     and (b.status in ('returned', 'closed')
          or (e.previous_return_at <= p_now and (e.new_return_at <= p_now or b.return_at <> e.previous_return_at or not app.booking_still_out(b, p_now))));
  get diagnostics n = row_count;
  if n > 0 then perform app.extension_links_close(); end if;$n$);

-- ---------------------------------------------------------------- 2. sign what is fine in one tap
create function app.drr_fine_items(p_user uuid, p_booking uuid, p_side text) returns text[]
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select coalesce(array_agg(i.item order by array_position(app.drr_items(), i.item)), '{}')
    from (select app.drr_facts(p_booking) as f offset 0) x
    join deposit_review_items i on i.booking_id = p_booking and i.finance_result is null
   where x.f #>> array[i.item, 'suggest'] = 'ok'
     and case i.item
           when 'fuel' then x.f #>> '{fuel,out_pct}' is not null and x.f #>> '{fuel,in_pct}' is not null
           when 'km' then x.f #>> '{km,driven}' is not null
           when 'late' then x.f #>> '{late,back}' is not null
           when 'cleaning' then x.f #>> '{cleaning,at_return}' is not null
           -- Finance opens the toll account and every ticket place itself
           when 'tickets' then p_side = 'fleet'
           when 'tolls' then p_side = 'fleet'
           else false end
     and case p_side
           when 'fleet' then i.fleet_result is null and (app.user_is_admin(p_user) or app.user_va_has(p_user, 'fleet'))
           when 'finance' then i.fleet_result = 'ok' and app.user_runs_finance(p_user) and (app.user_is_admin(p_user) or i.fleet_by is distinct from p_user)
           else false end
$$;
revoke all on function app.drr_fine_items(uuid, uuid, text) from public, anon, authenticated;
grant execute on function app.drr_fine_items(uuid, uuid, text) to service_role;

create function app.drr_sign_fine(p_user uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare
  b bookings := app.drr_booking(p);
  v_side text := coalesce(p ->> 'side', '');
  v_items text[];
  v_item text;
  v_out jsonb;
begin
  if b.id is null then raise exception 'Booking not found' using errcode = 'P0002'; end if;
  if jsonb_typeof(p -> 'items') is distinct from 'array' then raise exception 'Choose the items to sign' using errcode = '22023'; end if;
  perform 1 from deposit_reviews where booking_id = b.id for update;
  select array_agg(distinct x) into v_items from jsonb_array_elements_text(p -> 'items') x;
  if v_items is null then raise exception 'Choose the items to sign' using errcode = '22023'; end if;
  if not v_items <@ app.drr_fine_items(p_user, b.id, v_side) then
    raise exception 'Something changed on this return, or an item needs a look: reload the page and sign that one on its own' using errcode = '23514';
  end if;
  foreach v_item in array v_items loop
    v_out := app.drr_sign(p_user, jsonb_build_object('booking', b.id, 'side', v_side, 'item', v_item, 'result', 'ok'));
  end loop;
  return v_out || jsonb_build_object('items_signed', cardinality(v_items));
end $$;
revoke all on function app.drr_sign_fine(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.drr_sign_fine(uuid, jsonb) to service_role;

select pg_temp.patch_fn('app.drr_sign(uuid, jsonb)', $o$begin
  if b.id is not null$o$, $n$begin
  if p ? 'items' then return app.drr_sign_fine(p_user, p); end if;
  if b.id is not null$n$);
select pg_temp.patch_fn('app.drr_view(uuid, jsonb)', $o$|| jsonb_build_object('messages',$o$,
  $n$|| jsonb_build_object('fine', jsonb_build_object('fleet', to_jsonb(app.drr_fine_items(p_user, (app.drr_booking(p)).id, 'fleet')),
      'finance', to_jsonb(app.drr_fine_items(p_user, (app.drr_booking(p)).id, 'finance')))) || jsonb_build_object('messages',$n$);

-- "Review done" on a photo review was always refused ("The photo set has not been reviewed"): no screen calls the review
-- itself, so a clean return waited for the night job. Pressing Done is the review.
select pg_temp.patch_fn('app.complete_task(uuid, uuid, text, boolean)', $o$  v_problem := app.task_completion_problem(p_task);
$o$, $n$  if t.completion_rule = 'report_reviewed' and t.related_table = 'condition_reports' and app.user_runs_fleet(p_by) and exists (
       select 1 from condition_reports c where c.id = t.related_id and c.completed_at is not null and c.reviewed_at is null) then
    perform app.review_condition_report(t.related_id, p_by);
  end if;
  v_problem := app.task_completion_problem(p_task);
$n$);
-- Fleet's last signature is the same comparison of the photos: the statement no longer waits for a second one
select pg_temp.patch_fn('app.drr_sign_pre1108(uuid, jsonb)', $o$perform app.resolve_tasks(array['deposit_review_fleet'], b.id, p_user, 'Fleet signed every item');$o$,
  $n$perform app.resolve_tasks(array['deposit_review_fleet'], b.id, p_user, 'Fleet signed every item');
    if app.user_runs_fleet(p_user) and exists (select 1 from condition_reports c where c.booking_id = b.id and c.kind = 'return' and c.completed_at is not null and c.reviewed_at is null) then
      perform app.submit_return_findings(b.id, p_user);
    end if;$n$);

-- the site's own note of the return (T7, "Damage none.") is not a person's word (REQ-1384): it held every confirmed return's deposit
select pg_temp.patch_fn('app.deposit_damage_messages(uuid)', $o$(ms.direction = 'inbound' or ms.sent_by is not null) and$o$,
  $n$(ms.direction = 'inbound' or (ms.sent_by is not null and ms.template_code is distinct from 'T7')) and$n$);

-- a place that can only be searched with a ticket number is never "None found": one press says so for all of them
alter table deposit_review_ticket_checks drop constraint deposit_review_ticket_checks_result_check;
alter table deposit_review_ticket_checks add constraint deposit_review_ticket_checks_result_check check (result in ('none_found', 'ticket', 'number_only'));
alter table deposit_review_ticket_checks drop constraint deposit_review_ticket_checks_check;
alter table deposit_review_ticket_checks add constraint deposit_review_ticket_checks_check check (result <> 'ticket' or toll_ticket_id is not null);

create function app.drr_number_places() returns text[]
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select coalesce(array_agg(x ->> 'key'), '{}') from jsonb_array_elements((app.settings()).deposit_review_ticket_places) x where x ->> 'lookup' = 'number'
$$;
revoke all on function app.drr_number_places() from public, anon, authenticated;
grant execute on function app.drr_number_places() to service_role;

select pg_temp.patch_fn('app.drr_ticket_check(uuid, jsonb)', $o$  select x into pl from jsonb_array_elements(r.places) x where x ->> 'key' = p ->> 'place';$o$,
  $n$  if v_result = 'number_only' then
    insert into deposit_review_ticket_checks (booking_id, place_key, place_name, url, result, checked_by)
    select b.id, x ->> 'key', x ->> 'name', x ->> 'url', 'number_only', p_user from jsonb_array_elements(r.places) x where x ->> 'key' = any (app.drr_number_places())
    on conflict (booking_id, place_key) do nothing;
    return app.drr_state(b.id) || jsonb_build_object('result', v_result);
  end if;
  select x into pl from jsonb_array_elements(r.places) x where x ->> 'key' = p ->> 'place';
  if v_result = 'none_found' and pl ->> 'key' = any (app.drr_number_places()) then
    raise exception '% can only be searched with a ticket number: use the button that records those places together', pl ->> 'name' using errcode = '23514';
  end if;$n$);
select pg_temp.patch_fn('app.drr_view(uuid, jsonb)', $o$|| jsonb_build_object('fine',$o$, $n$|| jsonb_build_object('number_places', to_jsonb(app.drr_number_places())) || jsonb_build_object('fine',$n$);

-- ---------------------------------------------------------------- 3. an e-Transfer to confirm shows only to somebody who may confirm it
create function app.may_confirm_etransfer(p_user uuid, p_report uuid) returns boolean
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select coalesce((select app.manual_payment_allowed(p_user, r.amount_cents) is null from etransfer_reports r where r.id = p_report), true)
$$;
revoke all on function app.may_confirm_etransfer(uuid, uuid) from public, anon, authenticated;
grant execute on function app.may_confirm_etransfer(uuid, uuid) to service_role;

-- the To do stays in Finance's queue (the Finance agent and the Admins see it there; REQ-1377 keeps it off the owner's own list)
select pg_temp.patch_fn('app.va_read_pre0071_inner(uuid, text, jsonb)', $o$'plate', (select x.plate from vehicles x where x.id = t.vehicle_id))
             order by case t.priority when 'urgent' then 1 when 'high' then 2 when 'normal' then 3 else 4 end, t.due_at nulls last, t.created_at)
      from tasks t where t.status in ('open', 'in_progress', 'waiting') and (t.queue = v_fn or t.assigned_to = p_user)$o$,
  $n$'plate', (select x.plate from vehicles x where x.id = t.vehicle_id))
             order by case t.priority when 'urgent' then 1 when 'high' then 2 when 'normal' then 3 else 4 end, t.due_at nulls last, t.created_at)
      from tasks t where t.status in ('open', 'in_progress', 'waiting')
       and (t.assigned_to = p_user or (t.queue = v_fn and (t.task_type <> 'etransfer_check' or app.may_confirm_etransfer(p_user, t.related_id))))$n$);
select pg_temp.patch_fn('app.va_read_pre0071_inner(uuid, text, jsonb)', $o$t.queue = v_fn and t.status$o$,
  $n$t.queue = v_fn and (t.task_type <> 'etransfer_check' or t.assigned_to = p_user or app.may_confirm_etransfer(p_user, t.related_id)) and t.status$n$, 7);

-- ---------------------------------------------------------------- 4. "New here?" closed once
select pg_temp.patch_fn('app.guide_banner(uuid, text)', $o$and not exists (select 1 from guide_reads r where r.user_id = p_user and r.portal = p_portal
                        and (r.banner_dismissed_at is not null or r.last_opened_at is not null))$o$,
  $n$and not exists (select 1 from guide_reads r where r.user_id = p_user
                        and (r.banner_dismissed_at is not null or (r.portal = p_portal and r.last_opened_at is not null)))$n$);
