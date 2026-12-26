-- 7791 (REQ-1405, Dec 26 2026): Admin, Email campaigns timed out ("Our servers are busy right now"). It counts who may get
-- a campaign by asking app.marketing_can_email for each contact, and three of its checks read whole tables for each one
-- (every booking and renter, every owner, every lead): 3,000 contacts took 26 seconds on a copy, now under 3. A campaign
-- chooses its readers the same way. The rules are unchanged: each check searches by the address first, and the check that
-- works out what a renter owes runs last, only for a renter's own bookings.

-- who texted STOP (7789), the same answer: plpgsql keeps its plan, a plain SQL function plans again for every contact
create or replace function app.email_texted_stop(p_email text) returns boolean
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_email text := lower(btrim(p_email));
begin
  if coalesce(v_email, '') = '' then return false; end if;
  return (
    with r as (select x.id, x.mobile, x.sms_opt_out_at from renters x where lower(btrim(coalesce(x.email, ''))) = v_email
               union select x.id, x.mobile, x.sms_opt_out_at from renters x join users u on u.id = x.user_id where lower(u.email) = v_email),
    n as (select app.phone_e164(r.mobile) as number from r
          union select app.phone_e164(u.phone) from users u where lower(u.email) = v_email
          union select app.phone_e164(l.phone) from leads l where lower(l.email) = v_email)
    select exists (select 1 from r where r.sms_opt_out_at is not null)
        or exists (select 1 from phone_threads t join r on r.id = t.renter_id where t.opted_out_at is not null)
        or exists (select 1 from phone_threads t join n on n.number = t.number where t.opted_out_at is not null));
end $$;

create or replace function app.marketing_hold_renter(p_email text, p_user uuid default null) returns boolean
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_email text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  v_mine uuid[];
begin
  -- one index search each, never a condition over every booking
  v_mine := array(select r.id from renters r where r.user_id = p_user
            union select r.id from renters r where lower(btrim(coalesce(r.email, ''))) = v_email and lower(r.email) = v_email
            union select r.id from users u join renters r on r.user_id = u.id where lower(u.email) = v_email);
  if cardinality(v_mine) = 0 then return false; end if;
  return exists (
    select 1 from bookings b
     where b.renter_id = any (v_mine)
       and b.booking_type <> 'owner'
       and b.created_at > now() - interval '18 months'
       and (b.status = 'on_rent' or app.booking_is_out(b, now())
            or (b.status in ('confirmed', 'on_rent', 'returned', 'closed') and (app.booking_amount_owed(b.id) > 0 or app.booking_balance_open(b.id) > 0))));
end $$;

create or replace function app.owner_only_email(p_email text) returns boolean
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_email text := lower(btrim(p_email));
begin
  if not (exists (select 1 from owners o where lower(btrim(coalesce(o.email, ''))) = v_email and o.email is not null)
          or exists (select 1 from users u join user_roles ur on ur.user_id = u.id where lower(u.email) = v_email and ur.role::text = 'owner')
          or exists (select 1 from leads l where lower(btrim(coalesce(l.email, ''))) = v_email and l.email is not null and l.kind in ('owner_program', 'owner_recruit') and l.status <> 'spam')) then
    return false;
  end if;
  return not exists (select 1 from renters r left join users u on u.id = r.user_id join bookings b on b.renter_id = r.id
                      where v_email in (lower(btrim(r.email)), lower(btrim(u.email)))
                        and coalesce(b.booking_type::text, 'standard') <> 'owner' and b.status::text not in ('declined', 'cancelled', 'expired'));
end $$;

create or replace function app.marketing_can_email(p_email text) returns boolean
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  return nullif(btrim(coalesce(p_email, '')), '') is not null
     and not app.email_suppressed(p_email, true)
     and not app.email_is_test(p_email)
     and not app.owner_only_email(p_email)
     and coalesce((select bool_and(app.has_marketing_consent(u.id, 'express')) from users u where lower(u.email) = lower(btrim(p_email))),
                  coalesce((app.settings()).marketing_everyone_enabled, false))
     -- the money and the calendar last: they cost the most
     and not app.marketing_hold_renter(p_email);
end $$;

create index if not exists leads_owner_kinds_email_idx on public.leads (lower(btrim(coalesce(email, '')))) where kind in ('owner_program', 'owner_recruit');
