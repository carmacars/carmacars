-- 7907 (REQ-1501, the owner, Dec 31): "2, 3, maybe even 4 times per lead and per request and per website visits and everything. It should be live chat
-- messages". The chat greeted once a visit. It now writes up to four times while the visitor looks, each time about the page they are on.
set local check_function_bodies = off;

create function app.chat_nudge_for(p_page text, p_step integer, p_back boolean) returns text
language plpgsql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare
  v_first text := app.chat_greeting_for(p_page);   -- null on a page where the chat never writes first
  v_car text;
begin
  if v_first is null or coalesce(p_step, 1) not between 1 and 4 then return null; end if;
  select 'the ' || concat_ws(' ', v.year, v.make, v.model) into v_car
    from vehicle_listings l join vehicles v on v.id = l.vehicle_id
   where l.slug = substring(split_part(split_part(p_page, '?', 1), '#', 1) from '^/cars/([a-z0-9-]+)/?$') and l.status::text = 'published' limit 1;
  return case coalesce(p_step, 1)
    when 1 then case when p_back then 'Welcome back. ' || case when v_car is null then 'Still looking for a car? Tell me your dates and I will show you what is free.'
                                                                else 'Still thinking about ' || v_car || '? Tell me your dates and I will check it.' end
                     else v_first end
    when 2 then case when v_car is null then 'Which days do you need a car? Send me the dates and I will show you what is free.' else 'Which days do you want ' || v_car || '? Send me the dates and I will check it.' end
    when 3 then case when v_car is null then 'Not sure which one to take? Tell me how many seats you need and your price a day.' else 'Want ' || v_car || ', or one like it for less? Tell me your price a day.' end
    else 'Anything holding you back? Ask me about insurance, the deposit, delivery or payment.' end;
end $$;

drop function public.chat_greeting(text);
create function public.chat_greeting(p_page text, p_step integer default 1, p_back boolean default false) returns jsonb
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select jsonb_build_object('after', case when s.chat_enabled then s.chat_greeting_seconds else 0 end,
                            'text', case when s.chat_enabled and s.chat_greeting_seconds > 0 then app.chat_nudge_for(left(p_page, 300), p_step, p_back) end)
    from (select (app.settings()).*) s
$$;
revoke all on function public.chat_greeting(text, integer, boolean) from public;
grant execute on function public.chat_greeting(text, integer, boolean) to anon, authenticated, service_role;
revoke all on function app.chat_nudge_for(text, integer, boolean) from public, anon, authenticated;
grant execute on function app.chat_nudge_for(text, integer, boolean) to service_role;

-- a chat that was opened from one of them starts with the words the visitor saw
do $$
declare
  f regprocedure; d text;
  v_old text := $q$coalesce(app.chat_greeting_for(coalesce(nullif(p ->> 'greeting_page', ''), p ->> 'page')), ps.chat_greeting_text)$q$;
begin
  select p.oid::regprocedure into strict f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'app' and position(v_old in p.prosrc) > 0;
  d := pg_get_functiondef(f);
  if (length(d) - length(replace(d, v_old, ''))) / length(v_old) <> 1 then raise exception '7907: % has changed', f; end if;
  execute replace(d, v_old, $q$coalesce(app.chat_nudge_for(coalesce(nullif(p ->> 'greeting_page', ''), p ->> 'page'), case when p ->> 'greeting_step' ~ '^[1-4]$' then (p ->> 'greeting_step')::integer else 1 end, p ->> 'greeting_back' = 'true'), ps.chat_greeting_text)$q$);
end $$;
