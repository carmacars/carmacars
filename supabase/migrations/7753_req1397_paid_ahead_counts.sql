-- REQ-1397 (Dec 25): a pay link made before the longer rental was saved is "later" money (nothing was open on the booking yet), so the
-- booking still showed the added days as owed after they were paid. When a staff edit leaves exactly that amount open, the payment
-- pays the booking itself. Only an exact match, only before the return, only a payment of the last 7 days that paid no charge and has no refund.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then raise exception '7753: % is not the version this patch was written for', p_sig; end if;
  execute replace(d, p_old, p_new);
end $$;

create function app.paid_ahead_counts(p_booking uuid) returns uuid
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_open bigint;
  q record;
begin
  if not exists (select 1 from bookings b where b.id = p_booking and b.status::text in ('confirmed', 'on_rent')) then return null; end if;
  v_open := app.booking_part_open(p_booking, 'balance');
  if coalesce(v_open, 0) <= 0 then return null; end if;
  select r.id, r.payment_id into q from payment_requests r join payments p on p.id = r.payment_id
   where r.booking_id = p_booking and r.kind = 'charge' and r.covers = 'later' and r.status = 'paid' and not r.on_statement
     and p.purpose = 'post_rental' and p.kind = 'charge' and p.status = 'succeeded' and p.amount_cents = v_open and p.processed_at > now() - interval '7 days'
     and not exists (select 1 from booking_line_items l where l.payment_id = p.id)
     and not exists (select 1 from refunds f where f.payment_id = p.id and f.status <> 'rejected')
     and not exists (select 1 from payments c where c.parent_payment_id = p.id)
   order by p.processed_at desc limit 1 for update of r, p;
  if q.id is null then return null; end if;
  update payment_requests set covers = 'balance' where id = q.id;
  update payments set purpose = 'booking_total' where id = q.payment_id;
  perform app.booking_tie_lines(p_booking, 'balance', q.payment_id);
  return q.payment_id;
end $$;
revoke all on function app.paid_ahead_counts(uuid) from public, anon, authenticated;
grant execute on function app.paid_ahead_counts(uuid) to service_role;

select pg_temp.patch_fn('app.booking_staff_edit_pre1066(uuid, jsonb)'::regprocedure,
  E'  perform set_config(''app.partly_paid_edit'', '''', true);\n  select * into b from bookings where id = b.id;\n',
  E'  perform set_config(''app.partly_paid_edit'', '''', true);\n  if (select x.total_due_at_booking_cents from bookings x where x.id = b.id) > b0.total_due_at_booking_cents then perform app.paid_ahead_counts(b.id); end if;\n  select * into b from bookings where id = b.id;\n');

-- a rental already in this state (nobody is written to: the payment only moves to the booking's own part)
do $$
declare r record;
begin
  for r in select distinct q.booking_id as id from payment_requests q join bookings b on b.id = q.booking_id
            where q.kind = 'charge' and q.covers = 'later' and q.status = 'paid' and b.status::text in ('confirmed', 'on_rent') loop
    if app.paid_ahead_counts(r.id) is not null then perform app.commission_sync(r.id); end if;
  end loop;
end $$;
