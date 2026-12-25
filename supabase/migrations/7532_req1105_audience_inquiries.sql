-- 7532 (REQ-1105; owner Dec 12 2026): people who asked us in the last 6 months join the marketing audience.
-- The owner, Dec 12: "How are there only 319 emails to send to? There should be way more."
-- Live count (vps-ops email-reach, Dec 12): 897 distinct addresses held; 375 in the audience and emailable, 31 more in it but
-- unsubscribed or bounced, 86 staff, owners or investors. Of the 427 left out, 214 are job applicants, 179 company, vendor or
-- automated inboxes, 6 insurers or adjusters and 34 personal addresses: mostly people who emailed rent@ and leads staff typed
-- in (2520 left out leads with source manual, phone or import, and never read the inbox). Most other customers reach us by
-- phone or through Turo, with no email held (143 leads with a phone only, 257 callers never matched).
-- CASL implied consent: a purchase or rental lasts 2 years, an inquiry 6 months. Renters stay in as before (2520's audience,
-- the owner's lawyer-approved rule). New, with consent basis 'implied_inquiry':
--   1. Renter leads staff typed in or took by phone or import (not spam, not do-not-contact, not a Turo guest), for 6 months
--      from the lead.
--   2. People who emailed us from a personal mailbox (gmail, outlook, icloud and the like), for 6 months from their last email;
--      never an automated or role inbox, staff, owners, investors, partners, insurers, adjusters or job applicants.
-- An address whose only sources are inquiries leaves the audience by itself after 6 months (the hourly rebuild). Unsubscribes,
-- bounces and complaints stay out at send time (app.marketing_can_email, unchanged). SCHEMA_MARKER 7532.

alter table marketing_contacts drop constraint if exists marketing_contacts_first_source_check;
alter table marketing_contacts add constraint marketing_contacts_first_source_check
  check (first_source in ('renter', 'account', 'lead', 'unfinished_form', 'inquiry'));
alter table marketing_contacts drop constraint if exists marketing_contacts_consent_basis_check;
alter table marketing_contacts add constraint marketing_contacts_consent_basis_check
  check (consent_basis in ('provided_on_site', 'implied_inquiry'));
comment on column marketing_contacts.consent_basis is 'provided_on_site: the person gave the address on carmacars.ca or rented (2520). implied_inquiry (7532, REQ-1105): every source is an inquiry of the last 6 months (CASL implied consent); the address leaves when the 6 months pass.';

-- an address that is a person asking us, not a business, a robot or one of ours
create function app.marketing_inquiry_ok(p_email text) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select p_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and not app.email_is_test(p_email)
     and p_email !~ '@(carmacars\.ca|almash\.ca|blindspotcarrental\.ca)$'
     and p_email !~ '(no-?reply|donotreply|notification|mailer-daemon|postmaster|bounce|alerts?@|news(letter)?@|info@|support@|billing@|invoice|receipts?@|team@|hello@|sales@|admin@|accounts?@)'
     and not exists (select 1 from users u join user_roles ur on ur.user_id = u.id where lower(u.email) = p_email and ur.role::text in ('admin', 'va', 'field', 'owner'))
     and not exists (select 1 from users u where lower(u.email) = p_email and u.status::text = 'closed')
     and not exists (select 1 from leads l where lower(btrim(l.email)) = p_email and (l.do_not_contact_at is not null or l.status = 'spam'))
     and not exists (select 1 from owners o where lower(o.email) = p_email)
     and not exists (select 1 from investors i join users u on u.id = i.user_id where lower(u.email) = p_email)
     and not exists (select 1 from partners p where lower(p.email) = p_email)
     and not exists (select 1 from partner_signups p where lower(p.email) = p_email)
     and not exists (select 1 from referral_partners p where lower(p.email) = p_email)
     and not exists (select 1 from insurers i where lower(i.billing_email) = p_email)
     and not exists (select 1 from insurer_adjusters a where lower(a.email) = p_email)
     and not exists (select 1 from job_applications j where lower(j.email) = p_email)
$$;
revoke all on function app.marketing_inquiry_ok(text) from public, anon, authenticated;
grant execute on function app.marketing_inquiry_ok(text) to service_role;

create or replace function app.marketing_audience_refresh(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare n integer;
begin
  with src as (
    -- renters (customers), unless their account was closed
    select lower(btrim(coalesce(nullif(r.email, ''), u.email))) as email, split_part(btrim(r.legal_name), ' ', 1) as first_name,
           r.user_id, r.id as renter_id, 'renter'::text as source, 1 as rank, r.created_at as at
      from renters r left join users u on u.id = r.user_id
     where coalesce(u.status, 'active') <> 'closed'
    union all
    -- customer accounts: no staff, owner or investor role (one who is also a renter comes in above)
    select lower(btrim(u.email)), split_part(btrim(u.full_name), ' ', 1), u.id, null::uuid, 'account', 1, u.created_at
      from users u
     where u.status in ('active', 'invited')
       and not exists (select 1 from user_roles ur where ur.user_id = u.id and ur.role::text in ('admin', 'va', 'field', 'owner'))
       and not exists (select 1 from investors i where i.user_id = u.id)
    union all
    -- renter leads from the site (the Sales list's own segment), never spam, Turo guests, leads staff typed in or do-not-contact
    select lower(btrim(l.email)), split_part(btrim(coalesce(l.name, '')), ' ', 1), null::uuid, null::uuid, 'lead', 2, l.created_at
      from leads l
     where app.sl_type(l) = 'renter' and l.status <> 'spam' and l.kind <> 'turo_guest' and l.do_not_contact_at is null
       and coalesce(l.source, 'web') not in ('manual', 'turo', 'phone', 'import')
    union all
    -- forms left unfinished: an address typed in counts even when the form was never sent (never the owner forms)
    select lower(btrim(c.email)), split_part(btrim(coalesce(c.name, '')), ' ', 1), null::uuid, null::uuid, 'unfinished_form', 3, c.first_at
      from contact_captures c
     where c.form in ('booking_request', 'contact', 'chat', 'game', 'signup')
    union all
    -- REQ-1105 (7532): renter leads staff typed in or took by phone or import, for 6 months (CASL inquiry)
    select lower(btrim(l.email)), split_part(btrim(coalesce(l.name, '')), ' ', 1), null::uuid, null::uuid, 'inquiry', 3, l.created_at
      from leads l
     where app.sl_type(l) = 'renter' and l.status <> 'spam' and l.kind <> 'turo_guest' and l.do_not_contact_at is null
       and l.source in ('manual', 'phone', 'import') and l.created_at > p_now - interval '6 months'
       and app.marketing_inquiry_ok(lower(btrim(l.email)))
    union all
    -- REQ-1105 (7532): people who emailed us from a personal mailbox, for 6 months from their last email (CASL inquiry)
    select e.email, split_part(btrim(coalesce(e.from_name, '')), ' ', 1), null::uuid, null::uuid, 'inquiry', 3, e.at
      from (select lower(btrim(x.from_address)) as email, (array_agg(x.from_name order by x.received_at desc))[1] as from_name, max(x.received_at) as at
              from inbound_emails x where x.received_at > p_now - interval '6 months' and not x.automated group by 1) e
     where e.email ~ '@(gmail|googlemail|hotmail|outlook|live|yahoo|icloud|me|mac|msn|aol|rogers|bell|sympatico|shaw|telus|protonmail|proton|ymail|cogeco)\.[a-z.]+$'
       and app.marketing_inquiry_ok(e.email)
  ), ok as (
    select *, case source when 'renter' then 0 when 'account' then 1 when 'lead' then 2 when 'unfinished_form' then 3 else 4 end as ord
      from src where email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and not app.email_is_test(email)
  ), agg as (
    select email,
           -- ties fall in the order of the sources above: renter, account, lead, unfinished form, inquiry; then by the name or
           -- id itself, never by chance
           (array_agg(nullif(first_name, '') order by rank, at, ord, first_name) filter (where nullif(first_name, '') is not null))[1] as first_name,
           (array_agg(user_id order by at, ord, user_id) filter (where user_id is not null))[1] as user_id,
           (array_agg(renter_id order by at, ord, renter_id) filter (where renter_id is not null))[1] as renter_id,
           array_agg(distinct source order by source) as sources,
           (array_agg(source order by at, rank, ord))[1] as first_source,
           case when bool_and(source = 'inquiry') then 'implied_inquiry' else 'provided_on_site' end as consent_basis,
           min(rank)::smallint as rank, min(at) as first_seen_at, max(at) as last_seen_at
      from ok group by email
  ), up as (
    insert into marketing_contacts as m (email, first_name, user_id, renter_id, sources, first_source, consent_basis, rank, first_seen_at, last_seen_at, refreshed_at)
    select email, left(first_name, 60), user_id, renter_id, sources, first_source, consent_basis, rank, first_seen_at, last_seen_at, p_now from agg
    on conflict (email) do update set first_name = excluded.first_name, user_id = excluded.user_id, renter_id = excluded.renter_id,
           sources = excluded.sources, first_source = excluded.first_source, consent_basis = excluded.consent_basis, rank = excluded.rank,
           first_seen_at = excluded.first_seen_at, last_seen_at = excluded.last_seen_at, refreshed_at = excluded.refreshed_at
    returning 1)
  select count(*) into n from up;
  -- an address whose every source is gone (deleted, purged after 24 months, an inquiry over 6 months old) leaves the audience
  delete from marketing_contacts where refreshed_at < p_now;
  update marketing_campaign_sends s set status = 'skipped', reason = 'no longer in the audience'
   where s.status = 'waiting' and not exists (select 1 from marketing_contacts m where m.email = s.email);
  return n;
end $$;
