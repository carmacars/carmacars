-- 6612 (REQ-1053, Dec 12): the booking page's "Change the car" options took 2 to 6 s on every staff booking page (live
-- db-load, Dec 11 to 12: 195 slow reads in 96 h), because app.car_change_options prices every car in the fleet for the
-- booking's dates. The page only needs to know whether the booking's car may change; the list of cars and their prices
-- is needed only when the person opens the form.
-- 1. p.cars = false: the booking's own answer (refusal, total) without the cars. The page asks this way; the form asks
--    for the cars when it opens. Without p.cars the answer is as before.
-- 2. No JIT (as 6603 and 1080): a per-car function in a list passes the JIT cost limits.
-- Patched from the live definition (0910, unchanged since).
create function pg_temp.patch_fn(p_sig regprocedure, p_old text[], p_new text[]) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  for n in 1 .. array_length(p_old, 1) loop
    if position(p_old[n] in d) = 0 then raise exception '6612: the text to change was not found in %: %', p_sig, left(p_old[n], 120); end if;
    d := replace(d, p_old[n], p_new[n]);
  end loop;
  execute d;
end $$;

select pg_temp.patch_fn('app.car_change_options(uuid, jsonb)'::regprocedure,
  array['    ''cars'', coalesce((select jsonb_agg(',
        '                    where q.total is not null), ''[]''::jsonb));'],
  array['    ''cars'', case when p ->> ''cars'' = ''false'' then ''[]''::jsonb else coalesce((select jsonb_agg(',
        '                    where q.total is not null), ''[]''::jsonb) end);']);

alter function app.car_change_options(uuid, jsonb) set jit = off;
