-- REQ-1111 (Abbas Dec 12 2026 18:01 UTC, CC-10879): "Why is this an alert when he literally has the exact same name and
-- same dollar amount, the e-transfer checker needs to be smarter". A $600 deposit from MARK EVENS BAPTISTE DORESCA raised
-- "Match e-Transfer: no booking number and no open e-Transfer request" because only a booking number in the message or an
-- open e-Transfer request was tried.
-- Now, before a receipt is called unmatched for that reason, the bookings waiting for money (pending_payment, confirmed,
-- on_rent) are tried: the sender's name matches the renter or a driver on it (case and accents ignored, a middle name more
-- or less is fine) and the amount equals what is owed on it by e-Transfer (the rental, the deposit or both). Exactly one
-- such booking: it is matched (Finance confirms in one tap, as before). More than one: unmatched, saying so.

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

do $$ begin
  if exists (select 1 from pg_proc where proname = 'etransfer_receipt_unmatched_pre6717' and pronamespace = 'app'::regnamespace) then raise exception '6717 ran twice'; end if;
end $$;

-- the words of a name: lower case, accents off
create or replace function app.name_words(p text) returns text[]
language sql immutable set search_path = public, app, pg_temp as $$
  select coalesce(array_agg(w), '{}') from regexp_split_to_table(
    translate(lower(coalesce(p, '')), 'àáâäãåçèéêëìíîïñòóôöõùúûüýÿ', 'aaaaaaceeeeiiiinooooouuuuyy'), '[^a-z]+') w where length(w) >= 2
$$;

-- the same person: every word of one name is in the other (so a middle name more or less still matches), at least first and last
create or replace function app.etransfer_names_close(a text, b text) returns boolean
language sql immutable set search_path = public, app, pg_temp as $$
  select cardinality(app.name_words(a)) >= 2 and cardinality(app.name_words(b)) >= 2
     and (app.name_words(a) <@ app.name_words(b) or app.name_words(b) <@ app.name_words(a))
$$;

alter function app.etransfer_receipt_unmatched(uuid, text) rename to etransfer_receipt_unmatched_pre6717;

create function app.etransfer_receipt_unmatched(p_receipt uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r etransfer_receipts;
  v_n integer;
  v_b uuid;
begin
  select * into r from etransfer_receipts where id = p_receipt;
  if r.id is not null and r.status = 'unmatched' and r.booking_id is null and r.sender_name is not null
     and p_reason like 'No booking number in its message%' then
    select count(*), (array_agg(x.id))[1] into v_n, v_b
      from bookings x
      join renters rr on rr.id = x.renter_id
      left join users u on u.id = rr.user_id
      cross join lateral (select app.etransfer_owed(x.id) ow) o
     where x.status in ('pending_payment', 'confirmed', 'on_rent') and x.booking_type <> 'owner'
       and r.amount_cents in (nullif((o.ow ->> 'rental_cents')::bigint, 0), nullif((o.ow ->> 'deposit_cents')::bigint, 0),
                              nullif((o.ow ->> 'rental_cents')::bigint, 0) + nullif((o.ow ->> 'deposit_cents')::bigint, 0))
       and (app.etransfer_names_close(r.sender_name, rr.legal_name) or app.etransfer_names_close(r.sender_name, u.full_name)
            or exists (select 1 from booking_drivers bd where bd.booking_id = x.id and app.etransfer_names_close(r.sender_name, bd.full_name)));
    if v_n = 1 then
      return app.etransfer_receipt_attach(r.id, v_b, null, 'the sender''s name and the amount owed on the booking');
    elsif v_n > 1 then
      return app.etransfer_receipt_unmatched_pre6717(p_receipt, 'More than one booking of this name owes this amount: choose the booking');
    end if;
  end if;
  return app.etransfer_receipt_unmatched_pre6717(p_receipt, p_reason);
end $$;
select pg_temp.copy_grants('app.etransfer_receipt_unmatched(uuid, text)'::regprocedure, 'app.etransfer_receipt_unmatched_pre6717(uuid, text)'::regprocedure);
