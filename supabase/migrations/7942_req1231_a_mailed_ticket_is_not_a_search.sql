-- REQ-1231, REQ-1447 (the owner Dec 26): "We can't be returning a single deposit until you have checked tickets and tools across all cars."
-- Dec 31: two mailed Toronto notices were recorded with record_ticket_check, result ticket. That also wrote "none found" at Toronto for the
-- six other rentals of those two cars, though nobody had searched Toronto. Three of them hold a deposit.
-- A ticket now counts as a search only when the call says it was found by searching the plate on the page (searched).

create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if (length(d) - length(replace(d, p_old, ''))) <> length(p_old) then raise exception '% does not hold once: %', p_fn, p_old; end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.ticket_sweep_record(uuid,jsonb)', $o$  v_new boolean := false;
$o$, $n$  v_new boolean := false;
  -- 7942: a ticket from its mailed notice is logged, and says nothing about the other tickets of the plate
  v_searched boolean := coalesce(p ->> 'result', '') = 'none_found' or coalesce((p ->> 'searched')::boolean, false);
$n$);
-- a mailed notice is how a ticket shows at a place that needs its number, so it can be recorded there
select pg_temp.patch_fn('app.ticket_sweep_record(uuid,jsonb)', $o$    if v_lookup = 'number' then
      raise exception$o$, $n$    if v_lookup = 'number' and v_searched then
      raise exception$n$);
select pg_temp.patch_fn('app.ticket_sweep_record(uuid,jsonb)', $o$     where q.place_key = v_key and app.norm_plate(q.plate) in (select app.norm_plate(x) from unnest(v_plates) x)
    on conflict$o$, $n$     where v_searched and q.place_key = v_key and app.norm_plate(q.plate) in (select app.norm_plate(x) from unnest(v_plates) x)
    on conflict$n$);
select pg_temp.patch_fn('app.ticket_sweep_record(uuid,jsonb)', $o$    if v_lookup = 'unknown' then
      update$o$, $n$    if v_lookup = 'unknown' and v_searched then
      update$n$);
-- and what the page showed today stays: a blocked place is still blocked after a notice came by mail
select pg_temp.patch_fn('app.ticket_sweep_record(uuid,jsonb)', $o$where v_toll is not null) q)))
   where id = w.id;$o$, $n$where v_toll is not null) q)))
   where id = w.id and (v_result <> 'ticket' or v_searched);$n$);

select pg_temp.patch_fn('app.agent_finance_steps(text)', $o$result ticket with its number, amount and time (one plate a call), then$o$,
  $n$result ticket with its number, amount and time (one plate a call), and searched true when you found it by searching the plate on the page, never for a mailed notice; record every ticket the page shows, then$n$);

-- the two notices of Dec 31: the searches nobody made are taken back (their tickets stay in Tolls and tickets)
delete from deposit_review_ticket_checks where place_key = 'toronto' and note like 'Mailed Notice of %' and checked_at >= '2026-12-31' and checked_at < '2027-01-02';

-- the notice page said "charged by itself within the hour" while the job waits for a copy of the notice, or for the car to come back
select pg_temp.patch_fn('app.ticket_flow(uuid,text)', $o$    when v_stage = 'not_disputed' and v_charge then 'No grounds$o$,
  $n$    when v_stage = 'not_disputed' and v_charge and t.document_id is null then 'Attach a photo or PDF of the notice on this page. The renter is then charged by itself once the car is back (the deposit first, then a pay link).'
    when v_stage = 'not_disputed' and v_charge and t.matched_by is null and coalesce(t.match_confidence, 'none') <> 'high' then 'Confirm the booking (step 2). The renter is then charged by itself.'
    when v_stage = 'not_disputed' and v_charge and b.status not in ('returned', 'closed') then 'The renter is charged by itself once the rental is marked returned (the deposit first, then a pay link).'
    when v_stage = 'not_disputed' and v_charge then 'No grounds$n$);
