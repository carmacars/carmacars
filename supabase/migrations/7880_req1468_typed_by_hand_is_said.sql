-- 7880 (REQ-1468): a payment typed by hand stops an automatic match (app.etransfer_typed). The person who is then asked, and the agent
-- before that, are told so before the best guess: else they match it to that booking and the same money is recorded twice.
create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare
  d text := pg_get_functiondef(p_fn);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then raise exception '7880: "%" is not once in %', p_old, p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;

-- what to read first, for one booking or for every booking it could be; null when nothing was typed by hand
create function app.etransfer_typed_warning(p_receipt uuid, p_booking uuid default null) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select 'CHECK FIRST: ' || string_agg(distinct t.said, ', ') || ' was already written down by hand around that day, with no bank email of its own. If it is this money, do not record it again: set this e-Transfer aside as already recorded'
    from (select app.etransfer_typed(p_receipt, p_booking) said where p_booking is not null   -- also when that booking is no longer a candidate
          union all
          select app.etransfer_typed(p_receipt, k.booking_id) from app.etransfer_candidates(p_receipt) k
           where p_booking is null and (k.by_number or k.name_full or k.name_part or k.quoted or (k.fits and (k.timing or k.live)))) t where t.said is not null
$$;
revoke all on function app.etransfer_typed_warning(uuid, uuid) from public, anon, authenticated;
grant execute on function app.etransfer_typed_warning(uuid, uuid) to service_role;

select pg_temp.patch_fn('app.etransfer_guess(uuid)', $a$select concat_ws('. ',$a$, $b$select concat_ws('. ', app.etransfer_typed_warning(p_receipt),$b$);
-- and on the To do itself, whichever step opened it: a Match, a Check that names one booking, or the notice of an e-Transfer not proven
create function app.etransfer_warn_typed(p_receipt uuid) returns void
language sql security definer set search_path = public, app, pg_temp as $$
  update tasks t set detail = left(w.said || '. ' || replace(coalesce(t.detail, ''), w.said || '. ', ''), 6000)
    from etransfer_receipts r cross join lateral (select app.etransfer_typed_warning(r.id, r.booking_id) said offset 0) w
   where r.id = p_receipt and r.status in ('matched', 'unmatched') and w.said is not null
     and t.status = 'open' and (t.id = any (r.todo_task_ids) or (t.related_table = 'etransfer_reports' and t.related_id = r.report_id))
$$;
revoke all on function app.etransfer_warn_typed(uuid) from public, anon, authenticated;
grant execute on function app.etransfer_warn_typed(uuid) to service_role;
select pg_temp.patch_fn('app.etransfer_receipt_unmatched_ask(uuid)', '  return v;', '  perform app.etransfer_warn_typed(p_receipt);
  return v;');
select pg_temp.patch_fn('app.etransfer_receive(jsonb)', '  return app.etransfer_ask_person(r.id);', '  v_pair := app.etransfer_ask_person(r.id);
  perform app.etransfer_warn_typed(r.id);
  return v_pair;');

-- a sender we know: the same name (two words or more) already paid for one renter, and only for that one, and is nobody else we know. It
-- counts as the renter's own name only for exactly what the booking owes, and only when no other renter owes the same or wrote about that amount. It is
-- learned from a person's confirmation or a booking number in the message, never from what the site placed on weaker signs, and
-- forgotten when that payment is voided or refunded. Found Dec 26: a renter who pays every week from a bank
-- account with a short name was asked about every week
create function app.etransfer_payer(p_receipt uuid) returns uuid
language sql stable security definer set search_path = public, app, pg_temp as $$
  with e as (select id, sender_name n, app.name_words(sender_name) w from etransfer_receipts where id = p_receipt),
  -- every renter this name ever paid for counts, also one whose payment teaches nothing, and one it was taken off again (not_on)
  h as (select case when count(distinct b.renter_id) = 1 and bool_or(p.status = 'recorded' and b.id = p.booking_id and
             (upper(coalesce(p.memo, '')) ~ ('CC[^0-9A-Z]{0,2}' || substring(b.booking_number from '[0-9]+') || '([^0-9]|$)') or p.match_how like 'matched by %')
             and exists (select 1 from manual_payments m where m.payment_id = any (y.ids))
             and not exists (select 1 from manual_payments m where m.payment_id = any (y.ids) and m.voided_at is not null)
             and not exists (select 1 from refunds f where f.payment_id = any (y.ids) and f.status <> 'rejected')) then min(b.renter_id::text)::uuid end renter
          from e join etransfer_receipts p on app.name_words(p.sender_name) = e.w
          join bookings b on (p.id <> e.id and p.status = 'recorded' and b.id = p.booking_id) or b.id = any (p.not_on)
          left join etransfer_reports q on q.id = p.report_id
          cross join lateral (select coalesce(nullif(p.recorded_payment_ids, '{}'), q.payment_ids) ids) y
         where p.source = 'bank_email' and cardinality(e.w) >= 2)
  select h.renter from h, e where h.renter is not null and app.etransfer_sender_known(e.n) is null
     and not exists (select 1 from renters o left join users u on u.id = o.user_id where o.id <> h.renter and o.merged_into is null
                       and (app.etransfer_names_close(e.n, o.legal_name) or app.etransfer_names_close(e.n, u.full_name)))
     and not exists (select 1 from booking_drivers d join bookings b on b.id = d.booking_id where b.renter_id <> h.renter and app.etransfer_names_close(e.n, d.full_name))
$$;
revoke all on function app.etransfer_payer(uuid) from public, anon, authenticated;
grant execute on function app.etransfer_payer(uuid) to service_role;
select pg_temp.patch_fn('app.etransfer_candidates(uuid)', $a$from 'CC[^0-9A-Z]{0,2}([0-9]{4,7})') num$a$, $b$from 'CC[^0-9A-Z]{0,2}([0-9]{4,7})') num, app.etransfer_payer(e.id) payer$b$);
select pg_temp.patch_fn('app.etransfer_candidates(uuid)', 'app.etransfer_names_close(r.sender_name, bd.full_name)) name_full,', 'app.etransfer_names_close(r.sender_name, bd.full_name)) name_full, coalesce(b.renter_id = r.payer, false) paid_before,');
select pg_temp.patch_fn('app.etransfer_candidates(uuid)', '
    from s
', $b$
    from (select z.*, z.paid_before and z.fits and z.over = 0
                 and not exists (select 1 from s o where o.renter_id <> z.renter_id and not o.refused and (o.quoted or (o.live and o.fits)))
                 -- nor did another renter report this amount
                 and not exists (select 1 from etransfer_reports q join bookings qb on qb.id = q.booking_id where q.status = 'open' and q.receipt_id is null
                                   and qb.renter_id <> z.renter_id and abs(q.amount_cents - z.amt) <= 100) known from s z) s
$b$);
select pg_temp.patch_fn('app.etransfer_candidates(uuid)', 'coalesce(s.name_full, false)', 'coalesce(s.name_full, false) or s.known');
select pg_temp.patch_fn('app.etransfer_candidates(uuid)', 'case when s.name_full then', $b$case when s.known then 'this sender paid for this renter before' when s.name_full then$b$);
