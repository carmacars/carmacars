-- 7836 (REQ-1393): a photo whose file changed while its plate check waited is checked again.
-- Live, Dec 26: a plate check answers for the file it was given. When the photo was made again in the meantime (studio, sizes,
-- touch-up) plate_auto_apply rightly changes nothing ('changed'), but the job ended and nothing asked again: the photo stayed
-- "not checked" and private for good. Now the photo is queued again with the file it has now. plate_auto_queue takes only a photo
-- that is still due and has no open check, so a photo a person decided, or one that was replaced, is left alone.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7836: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.worker_listing_result(uuid, jsonb)'::regprocedure,
  '  return r;
end',
  '  if j.kind = ''plate_auto'' and j.vehicle_photo_id is not null and p #>> ''{output,plate_auto,applied}'' = ''false'' then
    perform app.plate_auto_queue(j.vehicle_photo_id);
  end if;
  return r;
end');
