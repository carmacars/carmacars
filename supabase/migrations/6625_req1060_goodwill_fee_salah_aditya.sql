-- 6625 (REQ-1060, owner Dec 12 2026 09:26 UTC): "Give [person 57] a management fee of 20% for last payout and this payout so he
-- gets paid a bit and make sure to make them aware of that in the chat and tell them it was done out of goodwill to earn
-- their trust. And do the same for [person 13]."
-- Their signed terms keep 30% of each rental. For October and November 2026 only, CarmaCars keeps 20%: each of their cars
-- gets an owner credit of 10% of the rental revenue on its October and November statements (a correction credit, shown on
-- the November statement as "Goodwill: management fee 20% instead of 30% for October and November"). Their fee terms do not
-- change, so nothing has to be signed again and December goes back to the signed 30% by itself. The unpaid invoices are still
-- taken from the payout (REQ-1054), so each is paid what is left. Idempotent; data only. SCHEMA_MARKER 6625.

do $$
declare
  r record;
  v_n integer := 0;
begin
  for r in
    select sv.vehicle_id, st.owner_id, round(sum(sv.owner_revenue_cents) * 0.10)::bigint as credit,
           sum(sv.owner_revenue_cents)::bigint as revenue
      from owner_statements st
      join owner_statement_vehicles sv on sv.owner_statement_id = st.id
      join owners o on o.id = st.owner_id
     where st.statement_month in (date '2026-10-01', date '2026-11-01') and st.status <> 'void'
       and st.statement_number not like 'MTD-%'
       and o.id in ('4390af3a-e080-4922-bdac-9c953879a709', '42fb4ec9-b108-43c3-aa45-39aafe1e233a')   -- [person 56], [person 13]
     group by sv.vehicle_id, st.owner_id
    having round(sum(sv.owner_revenue_cents) * 0.10) > 0
  loop
    if exists (select 1 from owner_credits c where c.vehicle_id = r.vehicle_id and c.owner_id = r.owner_id
                and c.description like 'Goodwill: management fee 20%%') then
      continue;
    end if;
    insert into owner_credits (owner_id, vehicle_id, kind, description, amount_cents, incurred_on, status)
    values (r.owner_id, r.vehicle_id, 'correction',
            'Goodwill: management fee 20% instead of 30% for October and November (10% of ' || app.fmt_money(r.revenue) || ' rental revenue)',
            r.credit, date '2026-12-07', 'open');
    insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
    values (null, 'owner_goodwill_credit', 'owners', r.owner_id::text,
            jsonb_build_object('vehicle_id', r.vehicle_id, 'amount_cents', r.credit, 'revenue_cents', r.revenue, 'req', 'REQ-1060', 'migration', '6625'));
    v_n := v_n + 1;
  end loop;
  raise notice '6625: % goodwill credits', v_n;
end $$;
