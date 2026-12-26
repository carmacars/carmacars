-- 7846 (REQ-1438): an extension that was approved and not paid could not be taken back by the renter: the page showed one
-- button, pay, so someone who picked one day and needed three had to call. The renter takes it back while it is unpaid,
-- its pay link closes, and the lengths are offered again. A long-term rental's next week is not theirs to take back.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then
    raise exception '7846: the text to change is not in % exactly once: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;

create function public.renter_withdraw_extension(p_extension uuid, p_by uuid) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare e booking_extensions;
begin
  -- the pay link first, as a payment on it does: the two never wait for each other
  perform 1 from payment_requests where extension_id = p_extension and status = 'open' order by id for update;
  select * into e from booking_extensions where id = p_extension for update;
  if e.id is null then raise exception 'Extension not found' using errcode = 'P0002'; end if;
  perform app.assert_booking_renter(e.booking_id, p_by);
  if e.rolling then raise exception 'This is the next week of your long-term rental: call us to change it' using errcode = '23514'; end if;
  perform app.decline_extension(p_extension, p_by);
  perform app.extension_links_close(e.booking_id);
end $$;
revoke all on function public.renter_withdraw_extension(uuid, uuid) from public, anon, authenticated;
grant execute on function public.renter_withdraw_extension(uuid, uuid) to service_role;

-- a staff member who rents a car takes back their own extension as its renter: no reason asked, no "declined" email
select pg_temp.patch_fn('app.decline_extension(uuid,uuid,text)'::regprocedure,
  $o$  if p_by is null or not (v_staff or$o$,
  $n$  v_staff := v_staff and not coalesce(app.is_booking_renter(e.booking_id, p_by), false);
  if p_by is null or not (v_staff or$n$);

-- the renter's page knows the next week of a long-term rental
select pg_temp.patch_fn('app.my_booking_0028(text)'::regprocedure,
  $o$'note', e.note) order by e.seq)$o$, $n$'note', e.note, 'rolling', e.rolling) order by e.seq)$n$);
