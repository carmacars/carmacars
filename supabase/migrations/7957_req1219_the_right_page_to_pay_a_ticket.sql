-- REQ-1219, REQ-1231 (the owner Jan 1 2027): "the finance agent still obviously isn't able to check tickets and totals. Like that has to be fixed."
-- 1. A Toronto parking ticket opened the speed camera page to pay: the longest place key won ("toronto_cameras" before "toronto"). Now a
--    camera offence takes a camera place and any other ticket takes another place; then the exact name, then the city before the province.
--    North York is Toronto, not York Region.
-- 2. The To do of a place the server cannot open says what a person does there; Toronto is searched with the company RIN.

create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if (length(d) - length(replace(d, p_old, ''))) <> length(p_old) then raise exception '% does not hold once: %', p_fn, p_old; end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.ticket_flow(uuid,text)', $o$where lower(coalesce(t.authority, '')) like '%' || lower(split_part(x ->> 'key', '_', 1)) || '%'
     order by length(x ->> 'key') desc limit 1;$o$,
  $n$where replace(lower(coalesce(t.authority, '')), 'north york', 'toronto') like '%' || lower(split_part(x ->> 'key', '_', 1)) || '%'
     order by (x ->> 'key' like '%camera%') = (t.kind = 'camera_offence' or coalesce(t.authority, '') ilike '%camera%') desc,
              lower(btrim(coalesce(t.authority, ''))) = lower(x ->> 'name') desc, x ->> 'key' = 'ontario_cameras', length(x ->> 'key') desc limit 1;$n$);

-- what a person does where the server's browser is refused (the same words in the To do that is open now)
create function app.ticket_place_by_hand(p_key text) returns text language sql immutable set search_path to 'public', 'app', 'pg_temp' as $$
  select case p_key
    when 'toronto' then 'The city refuses our server, so a person searches it, about a minute: open its page, press Agree, and search with the company RIN (Copy RIN on Admin > Deposit reviews > This sweep). The city shows tickets there from day 16 to day 30, for cars registered to the company. Enter each ticket it shows with Read a notice.'
    when 'richmond_hill' then 'The city refuses our server. Claude searches it by plate in the CarmaCars Chrome on Mondays, Wednesdays and Fridays at 1:23 pm. To do it by hand: open its page and search each plate on the list (Admin > Deposit reviews > This sweep). Enter a ticket it shows with Read a notice.'
    else 'A ticket there is seen only when its notice arrives by mail: give the notice to Read a notice the day it comes.' end $$;
revoke all on function app.ticket_place_by_hand(text) from public, anon, authenticated;
grant execute on function app.ticket_place_by_hand(text) to service_role;

select pg_temp.patch_fn('app.ticket_sweep_close(uuid,uuid)', $o$The page showed: %s\nA ticket there is seen only when its notice arrives by mail: give the notice to Read a notice the day it comes. The agent$o$, $n$The page showed: %s\n%s\nThe agent$n$);
select pg_temp.patch_fn('app.ticket_sweep_close(uuid,uuid)', $o$coalesce(v_place.v ->> 'note', 'nothing was noted'))$o$, $n$coalesce(v_place.v ->> 'note', 'nothing was noted'), app.ticket_place_by_hand(v_place.k))$n$);

update tasks set detail = replace(detail, 'A ticket there is seen only when its notice arrives by mail: give the notice to Read a notice the day it comes.', app.ticket_place_by_hand(substr(dedupe_key, 23)))
 where task_type = 'ticket_places_blocked' and dedupe_key in ('ticket_places_blocked:toronto', 'ticket_places_blocked:richmond_hill') and status in ('open', 'in_progress', 'waiting');
