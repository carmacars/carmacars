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
    from (select app.etransfer_typed(p_receipt, k.booking_id) said from app.etransfer_candidates(p_receipt) k
           where case when p_booking is null then k.by_number or k.name_full or k.quoted or (k.fits and k.timing) else k.booking_id = p_booking end) t where t.said is not null
$$;
revoke all on function app.etransfer_typed_warning(uuid, uuid) from public, anon, authenticated;
grant execute on function app.etransfer_typed_warning(uuid, uuid) to service_role;

select pg_temp.patch_fn('app.etransfer_guess(uuid)', $a$select concat_ws('. ',$a$, $b$select concat_ws('. ', app.etransfer_typed_warning(p_receipt),$b$);
-- and on a Check e-Transfer, which names one booking and has no best guess
select pg_temp.patch_fn('app.etransfer_receipt_unmatched_ask(uuid)', '  return v;', $b$  if r.status = 'matched' and app.etransfer_typed_warning(r.id, r.booking_id) is not null then
    update tasks set detail = left(app.etransfer_typed_warning(r.id, r.booking_id) || '. ' || coalesce(detail, ''), 6000)
     where status = 'open' and (id = any (r.todo_task_ids) or (related_table = 'etransfer_reports' and related_id = r.report_id)) and coalesce(detail, '') not like 'CHECK FIRST:%';
  end if;
  return v;$b$);

-- a sender we know: the same name (two words or more) already paid for one renter, and only for that one, and is nobody else we know. It
-- counts as the renter's own name only for exactly what the booking owes. Found Dec 26: a renter who pays every week from a bank
-- account with a short name was asked about every week
create function app.etransfer_payer(p_receipt uuid) returns uuid
language sql stable security definer set search_path = public, app, pg_temp as $$
  with e as (select id, sender_name n, app.name_words(sender_name) w from etransfer_receipts where id = p_receipt),
  h as (select case when count(distinct b.renter_id) = 1 then min(b.renter_id::text)::uuid end renter from e join etransfer_receipts p on p.id <> e.id and app.name_words(p.sender_name) = e.w join bookings b on b.id = p.booking_id
         where p.source = 'bank_email' and p.status = 'recorded' and cardinality(e.w) >= 2
           and (p.recorded_payment_ids = '{}' or exists (select 1 from manual_payments m where m.payment_id = any (p.recorded_payment_ids) and m.voided_at is null)))
  select h.renter from h, e where h.renter is not null and app.etransfer_sender_known(e.n) is null
     and not exists (select 1 from renters o where o.id <> h.renter and o.merged_into is null and app.etransfer_names_close(e.n, o.legal_name))
     and not exists (select 1 from booking_drivers d join bookings b on b.id = d.booking_id where b.renter_id <> h.renter and app.etransfer_names_close(e.n, d.full_name))
$$;
revoke all on function app.etransfer_payer(uuid) from public, anon, authenticated;
grant execute on function app.etransfer_payer(uuid) to service_role;
select pg_temp.patch_fn('app.etransfer_candidates(uuid)', $a$from 'CC[^0-9A-Z]{0,2}([0-9]{4,7})') num$a$, $b$from 'CC[^0-9A-Z]{0,2}([0-9]{4,7})') num, app.etransfer_payer(e.id) payer$b$);
select pg_temp.patch_fn('app.etransfer_candidates(uuid)', 'app.etransfer_names_close(r.sender_name, bd.full_name)) name_full,', 'app.etransfer_names_close(r.sender_name, bd.full_name)) name_full, coalesce(b.renter_id = r.payer, false) paid_before,');
select pg_temp.patch_fn('app.etransfer_candidates(uuid)', 'coalesce(s.name_full, false)', 'coalesce(s.name_full, false) or (s.paid_before and s.fits and s.over = 0)');
select pg_temp.patch_fn('app.etransfer_candidates(uuid)', 'case when s.name_full then', $b$case when s.paid_before and s.fits and s.over = 0 then 'this sender paid for this renter before' when s.name_full then$b$);
