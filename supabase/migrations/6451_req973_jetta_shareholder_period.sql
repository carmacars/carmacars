-- REQ-973: Mahad's 2024 VW Jetta is a shareholder car (Abbas, Dec 11 2026: Mahad gets 90 percent). Its fee history still
-- held a 30 percent "correction" period from Oct 15, which the owner portal showed. Replace it with the 10 percent
-- shareholder period, like the Malibu. Bookings already split keep their split (the shareholder split is 90/10 from the setting).
update vehicle_fee_history h
   set revenue_share_bps = 1000, source = 'shareholder'
  from vehicles v
 where h.vehicle_id = v.id and v.id = null::uuid /* the one car, picked by its plate on the live database */ and v.is_shareholder_owned
   and h.effective_to is null and h.source = 'correction' and h.revenue_share_bps = 3000
   and h.insurance_fee_cents = 0 and h.tracker_fee_cents = 0;
