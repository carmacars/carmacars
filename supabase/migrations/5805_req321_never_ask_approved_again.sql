-- 5805 (REQ-321). An approved document is never asked for again (the owner: "Why was it even saying they need to submit more docs when
-- they already submitted it and we approved it"). The renter's "what is missing" line in the emails (app.ntf_missing_items: the
-- confirmation, the reminders and every email that lists it) named "identity check for X" for any driver whose identity was not
-- verified yet, and "proof of coverage" for any booking without a confirmed coverage date, even when the licence photos or the
-- proof were already sent, waiting for review, or the licence was approved on an earlier booking. It now lists only what the renter
-- still has to send, the same rule as the renter's own to do (app.renter_todo, 0900, which reads app.licence_status, 4730): a
-- licence approved on any booking, a proof waiting for review or confirmed, and a Protection Plan or a card option 3 or 4 are never asked.
-- No applied migration is edited.
create or replace function app.ntf_missing_items(p_booking uuid) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(string_agg(x, ', ' order by o), '')
    from (select 'identity check for ' || n as x, 1 as o from jsonb_array_elements_text(coalesce(app.renter_todo(p_booking) -> 'licence', '[]'::jsonb)) n
          union all
          select 'proof of coverage', 2 where coalesce((app.renter_todo(p_booking) ->> 'coverage')::boolean, false)) s
$$;
