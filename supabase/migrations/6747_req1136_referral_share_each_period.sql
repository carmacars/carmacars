-- 6747 (REQ-1136, Dec 13 2026): an owner's referral share is paid each statement period, on the referred owner's
-- revenue earned in that period (a rental crossing the cutoff by its rental days, as the referred owner's own statement
-- shows it) and collected from the renter, instead of only once the referred booking has ended and been paid in full.
-- [person 4]'s 10% on [person 71]'s cars waited for each long rental to end (Dec 13).
--
-- One row per link, booking, car and month: the share of the revenue earned and collected through the period's last day,
-- less what earlier rows already paid. Rows not yet on a statement are worked out again at each build.

alter table owner_referral_shares drop constraint if exists owner_referral_shares_link_id_booking_id_vehicle_id_key;
alter table owner_referral_shares add constraint owner_referral_shares_one_a_month unique (link_id, booking_id, vehicle_id, payout_month);
comment on table owner_referral_shares is 'The referral share of an owner referral link (0543), per booking and month (6747): the share of the referred owner''s revenue earned and collected through the period, less earlier rows; paid on the referrer''s statement.';

create or replace function app.referral_shares_sync(p_referrer uuid, p_month date) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_month date := app.month_start(p_month);
  v_end date := app.statement_period_end(p_month);
  v_n integer;
begin
  -- rows not on a statement yet are worked out again
  delete from owner_referral_shares where referrer_owner_id = p_referrer and owner_statement_id is null;

  with s as (
    select l.id as link_id, l.share_bps, x.booking_id, x.vehicle_id, x.owner_revenue_cents, x.uncollected_cents,
           (b.status::text in ('returned', 'closed', 'cancelled', 'no_show') and x.counts_on <= v_end) as final,
           greatest(coalesce(x.segment_days, b.billable_days, 1), 1) as total,
           app.local_date(coalesce(x.segment_starts_at, b.pickup_at)) as start_d, b.status::text as bstatus
      from owner_referral_links l
      join booking_splits x on x.owner_id = l.referred_owner_id
      join bookings b on b.id = x.booking_id
     where l.referrer_owner_id = p_referrer and l.share_bps > 0
       and x.status <> 'reversed' and x.owner_revenue_cents > 0
       and x.payout_month < date '9999-01-01'
       and app.local_date(coalesce(x.segment_starts_at, b.pickup_at)) <= v_end
       and x.payout_month >= app.month_start(l.effective_from) and (l.effective_to is null or v_month < l.effective_to)
  ),
  e as (
    select s.*,
           least(
             case when s.final then s.owner_revenue_cents
                  when s.bstatus in ('cancelled', 'no_show') then 0
                  else round(s.owner_revenue_cents::numeric * least(s.total, greatest(0, v_end - s.start_d + 1)) / s.total)::bigint end,
             greatest(s.owner_revenue_cents - s.uncollected_cents, 0)) as base_through
      from s
  ),
  p as (
    select e.*, coalesce(q.base, 0) as p_base, coalesce(q.amt, 0) as p_amt
      from e left join lateral (select sum(r.base_cents) base, sum(r.amount_cents) amt from owner_referral_shares r
                                 where r.link_id = e.link_id and r.booking_id = e.booking_id and r.vehicle_id = e.vehicle_id) q on true
  )
  insert into owner_referral_shares (link_id, booking_id, vehicle_id, referrer_owner_id, payout_month, base_cents, share_bps, amount_cents)
  select p.link_id, p.booking_id, p.vehicle_id, p_referrer, v_month, p.base_through - p.p_base, p.share_bps,
         round(p.base_through * p.share_bps / 10000.0)::bigint - p.p_amt
    from p
   where round(p.base_through * p.share_bps / 10000.0)::bigint - p.p_amt <> 0
  on conflict (link_id, booking_id, vehicle_id, payout_month) do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end $$;
revoke all on function app.referral_shares_sync(uuid, date) from public, anon, authenticated;
