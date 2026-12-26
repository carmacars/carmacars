-- REQ-1424: a refund is asked for once. On Dec 26 the Finance agent asked for a full refund again, after an Admin had sent
-- it the day before: nothing on the request looked at the refunds already there. The money itself was guarded only by the
-- card processor and by refund_issue_begin once the first refund is paid.
create function app.refund_not_twice(p jsonb) returns void
language plpgsql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare
  v_booking uuid := (select id from bookings where id::text = p ->> 'booking' or booking_number = p ->> 'booking');
  v_new bigint := coalesce(nullif(p ->> 'amount_cents', '')::bigint, 0);
  v_before bigint;
  v_sent bigint;
  v_paid bigint;
begin
  select coalesce(sum(amount_cents), 0), coalesce(sum(amount_cents) filter (where status in ('processing', 'paid')), 0)
    into v_before, v_sent from refunds where booking_id = v_booking and status not in ('rejected', 'failed');
  if v_before = 0 then return; end if;
  select coalesce(sum(amount_cents), 0) into v_paid from payments
   where booking_id = v_booking and status = 'succeeded' and kind in ('charge', 'capture');
  if v_paid > 0 and v_before + v_new > v_paid then
    raise exception 'This booking already has refunds of % (% of it sent), and % was paid: % is left to refund. Look at the refunds on its Money tab first',
      app.fmt_money(v_before), app.fmt_money(v_sent), app.fmt_money(v_paid), app.fmt_money(greatest(v_paid - v_before, 0)) using errcode = '23514';
  end if;
end $$;
revoke all on function app.refund_not_twice(jsonb) from public, anon, authenticated;
grant execute on function app.refund_not_twice(jsonb) to service_role;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then
    raise exception '7796: the text to change is not in % exactly once: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;
select pg_temp.patch_fn(f::regprocedure, $q$  v_of := app.refund_of_check(p);$q$, $q$  v_of := app.refund_of_check(p);
  perform app.refund_not_twice(p);$q$)
  from unnest(array['app.admin_do_pre0135(uuid,text,jsonb)', 'app.va_do_pre0169(uuid,text,jsonb)']) f;
