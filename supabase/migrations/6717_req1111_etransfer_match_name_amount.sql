-- REQ-1111 (Abbas Dec 12 2026 18:01 UTC, CC-10879): "Why is this an alert when he literally has the exact same name and
-- same dollar amount, the e-transfer checker needs to be smarter". A $600 deposit from the renter, under his exact name, raised
-- "Match e-Transfer: no booking number and no open e-Transfer request" because only a booking number in the message or an
-- open e-Transfer request was tried.
-- Now, before a receipt is called unmatched for that reason, the bookings waiting for money (pending_payment, confirmed,
-- on_rent) are tried: the sender's name matches the renter or a driver on it (case and accents ignored, a middle name more
-- or less is fine) and the amount equals what is owed on it by e-Transfer (the rental, the deposit or both). Exactly one
-- such booking: it is matched (Finance confirms in one tap, as before). More than one: unmatched, saying so.
-- REQ-1112 (Abbas Dec 12 2026 18:34 UTC, ER-1035 "bankrollz" was a renter's $500 deposit): "Incoming e-transfers should
-- look at timing and see if it could possibly match up with a screenshot that a renter sends, as well as the timing of
-- amounts that are owed." Then the timing: the one booking still owed money by e-Transfer (no more than this amount owed in
-- all) whose renter texted the CarmaCars line a picture or about an e-Transfer from 30 minutes before to 30 minutes after it
-- was sent. A sender name that is a nickname or a business then still finds its booking.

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

-- the words of a name: accents off (capital ones first: lower() leaves them under the C locale), lower case
create or replace function app.name_words(p text) returns text[]
language sql immutable set search_path = public, app, pg_temp as $$
  select coalesce(array_agg(w), '{}') from regexp_split_to_table(
    lower(translate(coalesce(p, ''), 'ÀÁÂÄÃÅÇÈÉÊËÌÍÎÏÑÒÓÔÖÕÙÚÛÜÝàáâäãåçèéêëìíîïñòóôöõùúûüýÿ', 'AAAAAACEEEEIIIINOOOOOUUUUYaaaaaaceeeeiiiinooooouuuuyy')), '[^a-z]+') w where length(w) >= 2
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
  v_covers text;
  v_at timestamptz;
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
  -- REQ-1112: the timing. A renter who texted a picture (the e-Transfer screenshot) or about the e-Transfer around when it was sent
  if r.id is not null and r.status = 'unmatched' and r.booking_id is null and p_reason like 'No booking number in its message%' then
    select count(*), (array_agg(c.id))[1], (array_agg(c.covers))[1], (array_agg(c.at))[1] into v_n, v_b, v_covers, v_at
      from (select x.id, o.rent, o.dep, max(pa.started_at) at,
                   case when r.amount_cents = o.rent then 'rental' when r.amount_cents = o.dep then 'deposit' when r.amount_cents = o.rent + o.dep then 'both'
                        when o.rent = 0 then 'deposit' when o.dep = 0 then 'rental' end covers
              from bookings x
              cross join lateral (select coalesce((app.etransfer_owed(x.id) ->> 'rental_cents')::bigint, 0) rent,
                                         coalesce((app.etransfer_owed(x.id) ->> 'deposit_cents')::bigint, 0) dep) o
              join phone_activity pa on (pa.booking_id = x.id or pa.renter_id = x.renter_id)
             where x.status in ('pending_payment', 'confirmed', 'on_rent') and x.booking_type <> 'owner'
               and o.rent + o.dep >= r.amount_cents
               and pa.kind = 'text' and pa.direction = 'in'
               and pa.started_at between coalesce(r.sent_at, r.created_at) - interval '30 minutes' and coalesce(r.sent_at, r.created_at) + interval '30 minutes'
               and (jsonb_array_length(coalesce(pa.media, '[]'::jsonb)) > 0 or pa.body ~* 'e.?transfer|sent|paid|deposit|interac')
             group by x.id, o.rent, o.dep) c;
    if v_n = 1 then
      return app.etransfer_receipt_attach(r.id, v_b, null,
        format('the renter texted %s at %s, around when it was sent, and the booking owes at least this amount',
               'a picture or about the e-Transfer', to_char(v_at at time zone 'America/Toronto', 'HH12:MI am')), v_covers);
    end if;
  end if;
  return app.etransfer_receipt_unmatched_pre6717(p_receipt, p_reason);
end $$;
select pg_temp.copy_grants('app.etransfer_receipt_unmatched(uuid, text)'::regprocedure, 'app.etransfer_receipt_unmatched_pre6717(uuid, text)'::regprocedure);
