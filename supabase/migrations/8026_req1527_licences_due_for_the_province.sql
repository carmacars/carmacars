-- 8026 (REQ-1527, the owner, Jan 1 2027): every driver's licence is checked with its province before the car goes out. 7948 keeps the answer
-- and acts on it. This is the list a service is asked from: which licences are due now. Reading it changes nothing and asks nobody.
-- Each check costs money, so a licence is asked about once for a rental and never for a test booking:
--   due: a confirmed booking, or an accepted one still to be paid (staff can hand that car over too), not handed over, 
--   pickup in the next 48 hours (or up to 3 hours ago), a Canadian licence with a number;
--   not again within 7 days of an answer, except a refused licence the renter sent again after that answer (it may be put right);
--   at most 5 answers a driver in 24 hours, and only 3 minutes after the last photo came or was read (front and
--   back come one after the other). A photo that is still being read waits for its read; one the reader never read counts as sent again.
-- Not here: a driver added after the car went out. 7948 acts only before the handover.
create function app.licence_issuer_province(p_issuer text) returns text
language sql immutable as $$
  select case regexp_replace(upper(translate(coalesce(p_issuer, ''), 'Éé', 'EE')), '[^A-Z]', '', 'g')
    when 'ON' then 'ON' when 'ONT' then 'ON' when 'ONTARIO' then 'ON'
    when 'QC' then 'QC' when 'PQ' then 'QC' when 'QUEBEC' then 'QC'
    when 'BC' then 'BC' when 'BRITISHCOLUMBIA' then 'BC'
    when 'AB' then 'AB' when 'ALBERTA' then 'AB'
    when 'SK' then 'SK' when 'SASKATCHEWAN' then 'SK'
    when 'MB' then 'MB' when 'MANITOBA' then 'MB'
    when 'NB' then 'NB' when 'NEWBRUNSWICK' then 'NB'
    when 'NS' then 'NS' when 'NOVASCOTIA' then 'NS'
    when 'PE' then 'PE' when 'PEI' then 'PE' when 'PRINCEEDWARDISLAND' then 'PE'
    when 'NL' then 'NL' when 'NEWFOUNDLAND' then 'NL' when 'NEWFOUNDLANDANDLABRADOR' then 'NL'
    when 'YT' then 'YT' when 'YUKON' then 'YT'
    when 'NT' then 'NT' when 'NORTHWESTTERRITORIES' then 'NT'
    when 'NU' then 'NU' when 'NUNAVUT' then 'NU' end
$$;

create function app.licence_province_due(p_limit integer default 20, p_now timestamptz default now())
returns table (booking_id uuid, driver_id uuid, licence_number text, province text, pickup_at timestamptz)
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select q.booking_id, q.driver_id, q.licence_number, q.province, q.pickup_at from (
    select distinct on (d.driver_id, k.num) b.id as booking_id, d.driver_id, k.num as licence_number, i.province, b.pickup_at
      from bookings b
      join booking_drivers d on d.booking_id = b.id and d.driver_id is not null
      cross join lateral (select app.licence_number_in_use(b.id, d.driver_id) as num) k
      -- the province printed with this number, else the one on the driver's record when the record has this number
      cross join lateral (select app.licence_issuer_province(coalesce(
        (select case when l.country is null or upper(btrim(l.country)) in ('CA', 'CAN', 'CANADA') then l.issuer else 'OTHER' end from licence_reads l where l.driver_id = d.driver_id and l.issuer is not null
            and regexp_replace(upper(l.licence_number), '[^A-Z0-9]', '', 'g') = k.num order by (l.source = 'barcode') desc, l.created_at desc limit 1),
        (select r.licence_issuer from drivers r where r.id = d.driver_id and regexp_replace(upper(r.licence_number), '[^A-Z0-9]', '', 'g') = k.num))) as province) i
      left join lateral (select c.result, c.checked_at from licence_province_checks c where c.driver_id = d.driver_id and c.licence_number = k.num
                          order by c.checked_at desc limit 1) a on true
      left join lateral (select greatest((select max(l.created_at) from licence_reads l where l.driver_id = d.driver_id),
          (select max(u.uploaded_at) from verification_uploads u where u.driver_id = d.driver_id and u.kind in ('licence_front', 'licence_back'))) as at,
        exists (select 1 from verification_uploads u where u.driver_id = d.driver_id and u.booking_id = b.id and u.kind in ('licence_front', 'licence_back') and app.licence_read_open(u.id)) as reading) n on true
     where (b.status = 'confirmed' or b.status = 'pending_payment' and b.offer_approved_version = b.current_offer_version) and b.handed_over_at is null and not coalesce(b.is_placeholder, false) and not app.booking_is_test(b.id)
       and b.pickup_at between p_now - interval '3 hours' and p_now + interval '48 hours'
       and k.num is not null and i.province is not null
       and not n.reading and (n.at is null or n.at < p_now - interval '3 minutes')
       and (a.checked_at is null or a.checked_at < p_now - interval '7 days' or (a.result <> 'valid' and n.at > a.checked_at))
       and (select count(*) from licence_province_checks c where c.driver_id = d.driver_id and c.checked_at > p_now - interval '24 hours') < 5
     order by d.driver_id, k.num, b.pickup_at) q
   order by q.pickup_at, q.driver_id
   limit least(greatest(coalesce(p_limit, 20), 1), 100)
$$;

-- for the server job that asks the service; it has licence numbers, so nobody signed in may read it
create function public.server_licence_province_due(p_limit integer default 20) returns jsonb
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select coalesce(jsonb_agg(to_jsonb(d) order by d.pickup_at, d.driver_id), '[]'::jsonb) from app.licence_province_due(p_limit) d
$$;
revoke all on function app.licence_issuer_province(text), app.licence_province_due(integer, timestamptz), public.server_licence_province_due(integer) from public, anon, authenticated;
grant execute on function app.licence_issuer_province(text), app.licence_province_due(integer, timestamptz), public.server_licence_province_due(integer) to service_role;
