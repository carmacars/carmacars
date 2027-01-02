-- 7886 (REQ-1451, the owner Dec 26 2026: "the rental cover will cover the Porsche. That's fine."): the To do no longer
-- says not to buy for a luxury, exotic or listed make. The owner settled that our cars are covered. The limits from the
-- policy wording and terms (trucks, 365 days, drivers 19 to 75, Québec residents) stay.

create or replace function app.cover_excluded(b public.bookings) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case
    when exists (select 1 from vehicles v where v.id = b.vehicle_id and v.class::text = 'pickup')
      then 'RentalCover''s policy wording excludes trucks. Arrange other cover.'
    when b.return_at > b.pickup_at + interval '365 days'
      then 'RentalCover covers a rental of at most 365 days. Arrange other cover.'
    when exists (select 1 from unnest(app.cover_ages(b)) a where a < 19 or a > 75)
      then 'RentalCover covers drivers aged 19 to 75 only, and a driver is outside that. Arrange other cover.'
    when exists (select 1 from renters r where r.id = b.renter_id and upper(btrim(coalesce(r.province, ''))) in ('QC', 'QUEBEC', 'QUÉBEC'))
      then 'RentalCover is not sold to Québec residents. Arrange other cover.'
  end
$$;

-- the To dos and rows already written with the old sentence. It used to hide the other reasons, so they are worked out here.
do $fix$
declare
  o constant text := 'RentalCover''s rules exclude this car (luxury, exotic or high-performance). Do not buy it there without their written yes: arrange other cover.';
  x record; v_new text;
begin
  for x in select b.id as booking,
                  coalesce(app.cover_excluded(b), case when app.cover_paid(b) then 'Buy the policy at RentalCover.'
                    else 'The booking is not paid in full: check the money, then buy it by hand.' end) as said
             from bookings b
            where exists (select 1 from tasks t where t.booking_id = b.id and t.task_type in ('cover_buy', 'cover_missing') and position(o in t.detail) > 0
                            and t.status in ('open', 'in_progress', 'waiting'))
               or exists (select 1 from cover_policies c where c.booking_id = b.id and c.reason = o) loop
    update tasks set detail = replace(detail, o, x.said)
     where booking_id = x.booking and task_type in ('cover_buy', 'cover_missing') and status in ('open', 'in_progress', 'waiting');
    update cover_policies set reason = x.said, updated_at = now() where booking_id = x.booking and reason = o;
  end loop;
end $fix$;
