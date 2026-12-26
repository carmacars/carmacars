-- 7846 (REQ-1438): an extension that was approved and not paid could not be taken back by the renter: the page showed one
-- button, pay, so someone who picked one day and needed three had to call. The renter takes it back while it is unpaid,
-- its pay link closes, and the lengths are offered again. A long-term rental's next week is not theirs to take back.
create function public.renter_withdraw_extension(p_extension uuid, p_by uuid) returns void
language plpgsql set search_path = public, app, pg_temp as $$
declare e booking_extensions;
begin
  select * into e from booking_extensions where id = p_extension for update;
  if e.id is null then raise exception 'Extension not found' using errcode = 'P0002'; end if;
  perform app.assert_booking_renter(e.booking_id, p_by);
  if e.rolling then raise exception 'This is the next week of your long-term rental: call us to change it' using errcode = '23514'; end if;
  perform app.decline_extension(p_extension, p_by, 'Withdrawn by the renter');
  perform app.extension_links_close(e.booking_id);
end $$;
revoke all on function public.renter_withdraw_extension(uuid, uuid) from public, anon, authenticated;
grant execute on function public.renter_withdraw_extension(uuid, uuid) to service_role;
