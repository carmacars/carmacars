-- 7881 (REQ-1466): the connector tool mark_keeping_car runs the same door call as the booking page's button, previewed
-- then confirmed. keeping_set also takes a booking number, as every connector tool gives one.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then
    raise exception '7881: the text to change is not in % exactly once: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.keeping_set(uuid,jsonb)'::regprocedure,
  $o$where id = (p ->> 'booking')::uuid for update;$o$,
  $n$where id::text = p ->> 'booking' or booking_number = p ->> 'booking' for update;$n$);
select pg_temp.patch_fn('app.api_action(text)'::regprocedure, 'select case p_tool', $n$select case p_tool
    when 'mark_keeping_car' then '{"call":"ops_do","name":"keeping_set","target":"booking"}'::jsonb$n$);
