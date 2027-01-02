-- 7988 (REQ-1399): "keep the car longer?" was asked before the renter had it (Dec 31 2026: 22 minutes after the pickup time of a three-day
-- rental, half an hour before they came). A rental counts as due back only once 12 hours of it have passed, or half of it when it is shorter.
do $$
declare d text := pg_get_functiondef('app.cars_due_back(timestamptz)'::regprocedure); o text := $o$b.return_at <= p_now + interval '72 hours'$o$;
begin
  if (length(d) - length(replace(d, o, ''))) / length(o) <> 1 then raise exception '7988: the text to change is not once in app.cars_due_back'; end if;
  execute replace(d, o, o || $n$
     and p_now >= b.pickup_at + least(interval '12 hours', (b.return_at - b.pickup_at) / 2)   -- 7988$n$);
end $$;
