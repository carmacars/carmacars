-- 7944 (REQ-1525, Jan 1 2027): a rental from 7 pm to 10 am two days later is priced as 2 days, and the receipt said "Rental charge, 2 days".
-- The renter read it as a return at 7 pm, while the next renter waited. The price stays as it is. Where the days on the price are longer
-- than the time booked, the line says "2 rental days, return by Fri, Jan 1 at 10:00 am". The website says the same (web/src/lib/rental-days.ts).
create function app.rental_days_words(p_days integer, p_pickup timestamptz, p_return timestamptz) returns text
language sql immutable set search_path = public, app, pg_temp as $$
  select p_days || case when p_days * interval '24 hours' - (p_return - p_pickup) > interval '60 minutes'   -- the change of the clocks is no part day
                        then case when p_days = 1 then ' rental day' else ' rental days' end || ', return by ' || app.fmt_at(p_return)
                        when p_days = 1 then ' day' else ' days' end
$$;
revoke all on function app.rental_days_words(integer, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function app.rental_days_words(integer, timestamptz, timestamptz) to service_role;

do $$
declare d text := pg_get_functiondef('app.ntf_lines(uuid,text,uuid,uuid,uuid)'::regprocedure);
  o constant text := $o$', ' || b.billable_days || case when b.billable_days = 1 then ' day' else ' days' end$o$;
begin
  if (length(d) - length(replace(d, o, ''))) / length(o) <> 1 then raise exception '7944: app.ntf_lines does not say the days as expected'; end if;
  execute replace(d, o, $n$', ' || app.rental_days_words(b.billable_days::integer, b.pickup_at, b.return_at)$n$);
end $$;
