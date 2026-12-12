-- 6553 (REQ-1030, Abbas Dec 6): "don't allow debit for everyone, but ... allow debit from Air wallets if the debit option is turned on
-- the platform". Gating only: nothing here moves money.
--
-- The two platform switches already exist and are read in one place each:
--   renter debit and prepaid cards: program_settings.card_types_accepted ('credit' by default), read only by app.booking_card_ok
--     (checkout, staff pay links, deposit holds; 0230), with the per-booking override of an Admin or Sales;
--   owner bank debit on Airwallex: program_settings.owner_debit_enabled, read by the debit job's plan (app.server_jobs_due), the
--     debit day claim (app.owner_debit_claim_pre3270), the hourly fallback and the owner-use charge (app.owner_use_bill, 6266).
-- What was open: app.owner_debit_claim (3270) handed the debit job an owner-use charge that was due at once even while the switch was
-- off (an attempt scheduled before an Admin turned it off). Now the claim hands out nothing while the switch is off.

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '6553: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.owner_debit_claim(timestamptz, integer)'::regprocedure,
  $o$  -- the owner-use charges first, whatever the hour and whatever the day of the month$o$,
  $n$  -- REQ-1030 (6553): no bank debit is sent while Owner bank debit on Airwallex is off in Program settings
  if not (app.settings(app.local_date(p_now))).owner_debit_enabled then return '[]'::jsonb; end if;
  -- the owner-use charges first, whatever the hour and whatever the day of the month$n$);

comment on column program_settings.owner_debit_enabled is
  'Owner bank debit on Airwallex (REQ-1030): on, owner invoices due by bank debit are debited through the owner''s Airwallex pre-authorized debit on the debit day, and an owner-use charge at once; off, no debit is claimed or sent. Renter debit cards are card_types_accepted.';
