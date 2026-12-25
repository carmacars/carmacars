-- 7534 (REQ-1088, owner Dec 12): "13 payments are not matched to a booking yet ... I click this alert and it doesn't go
-- anywhere, and I'm not really too sure which payments are not matched to that booking yet".
--   * 7070 made the list of pages an alert may open again; pages added since are missing from it, so their alerts open the
--     home page. The three missing today are added, and web/src/features/alerts/types.test.ts now fails when a page is not
--     in the list.
--   * An "Airwallex payment is on no booking" To do closes by itself once that payment is recorded on a booking (the
--     processor id lands on payment_processor_details). All 13 in the November count were already on their bookings.
-- Built Dec 12 as 6666 and never merged; brought up to date Dec 24. No applied migration is edited.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7534: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;
select pg_temp.patch_fn('app.alert_routes()'::regprocedure, $o$'^/admin$',$o$,
  $n$'^/admin$', '^/admin/money/earnings$', '^/admin/reply-channels$', '^/staff/call-check$',$n$);

create function app.airwallex_untied_close() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if new.processor_payment_id is not null and exists (select 1 from payments p where p.id = new.payment_id and p.kind in ('charge', 'capture')) then
    update tasks t
       set status = 'done', completed_at = now(),
           completion_note = left('Recorded on ' || coalesce((select b.booking_number from payments p join bookings b on b.id = p.booking_id where p.id = new.payment_id), 'its booking')
                                  || ' (closed by itself)', 500)
     where t.task_type = 'airwallex_untied' and t.dedupe_key = 'airwallex_untied:' || new.processor_payment_id
       and t.status in ('open', 'in_progress', 'waiting');
  end if;
  return null;
end $$;
revoke all on function app.airwallex_untied_close() from public, anon, authenticated;
grant execute on function app.airwallex_untied_close() to service_role;
create trigger payment_processor_details_untied_close after insert or update of processor_payment_id on payment_processor_details
  for each row execute function app.airwallex_untied_close();

-- the ones already recorded close now
update tasks t
   set status = 'done', completed_at = now(), completion_note = 'Recorded on its booking (closed by 7534)'
 where t.task_type = 'airwallex_untied' and t.status in ('open', 'in_progress', 'waiting')
   and (app.stripe_payment_of(substring(t.dedupe_key from 'airwallex_untied:(.*)$'), null)).id is not null;
