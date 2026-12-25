-- 5250 (R50 hotfix 2, REQ-153; docs/changes/2026-11-28-referral-credits.md). The owner, Nov 28 11:25, on Admin owner
-- rewards: "The $100 for refer an owner shouldn't apply for previous referrals, only for future referrals and for [person 14].
-- Also, make it so that the owner has to be active with us for 6 months, not just one." And 11:27, for [person 14] only: "[person 14]
-- should be paid probably like a week after signing, like once we collect the first invoice for insurance or something."
--
-- 1. Program settings: owner_reward_refer_from (2026-11-28, Toronto) is the cutoff for both $100 credits: a referral
--    or a lead made before it earns nothing. owner_reward_refer_live_days is 180 (6 months), default and live value.
--    lead_gen_wait_days (7): the lead generator's credit is due no sooner than this many days after signing.
-- 2. Owner refers owner (3262): app.owner_reward_sync is replaced by its current definition with the refer loop
--    changed: only referrals made on or after the cutoff, the referred owner still active with a car still listed,
--    live 180 days. The words say "6 months". The Rewards tab and Admin owner rewards read the cutoff and the words.
-- 3. Lead generator (5134): a lead found on or after the cutoff whose owner signs gets a credit in a new status
--    waiting (with signed_at). It becomes pending_approval (the Admin approves it, as before) once the owner's first
--    insurance invoice is collected (paid, or taken from revenue) and lead_gen_wait_days have passed since signing,
--    whichever is later. app.lead_gen_credit_check is replaced; an invoice collected and an hourly job move it on.
-- 4. Existing credits: approved and paid stay as they are. pending_approval on a lead from before the cutoff is voided
--    with the reason; pending_approval on a lead from the cutoff on goes back to waiting until it is due.
-- No applied migration is edited: app.owner_reward_state, app.owner_rewards_admin and app.my_owner_leads are wrapped
-- (_pre5250); app.owner_reward_sync, app.lead_gen_credit_check and app.lead_generators_admin are replaced.
set local check_function_bodies = off;

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

-- ================================================================ 1. settings
alter table program_settings
  add column if not exists owner_reward_refer_from date not null default '2026-11-28',
  add column if not exists lead_gen_wait_days integer not null default 7 check (lead_gen_wait_days between 0 and 60);
alter table program_settings alter column owner_reward_refer_live_days set default 180;
update program_settings set owner_reward_refer_live_days = 180 where owner_reward_refer_live_days = 30;
select set_config('app.settings_gen', gen_random_uuid()::text, true);
comment on column program_settings.owner_reward_refer_from is 'Referral credits (5250, REQ-153): the $100 for referring an owner and the lead generator''s $100 are earned only for referrals and leads made on or after this day (Toronto). Earlier ones earn nothing.';
comment on column program_settings.owner_reward_refer_live_days is 'Owner rewards (3262, 5250): days the referred owner must have been with CarmaCars with a car live (180: 6 months).';
comment on column program_settings.lead_gen_wait_days is 'Owner-lead generators (5250, REQ-153): the credit is due once the owner''s first insurance invoice is collected, and no sooner than this many days after signing.';
comment on column program_settings.lead_gen_flat_cents is 'Owner-lead generators (5134, 5250): the flat amount earned for each lead they entered whose owner signs, due once the first insurance invoice is collected and lead_gen_wait_days have passed.';

-- ================================================================ helpers
create function app.owner_refer_live_words(p_days integer) returns text
language sql immutable set search_path = public, app, pg_temp as $$
  select case when p_days >= 60 and p_days % 30 = 0 then (p_days / 30) || ' months' when p_days = 1 then '1 day' else p_days || ' days' end
$$;
-- when the referral was made: the earliest of the referral lead, its credit row and the referral link
create function app.owner_referral_made_at(p_referrer uuid, p_referred uuid) returns timestamptz
language sql stable security definer set search_path = public, app, pg_temp as $$
  select least(
    (select min(least(c.created_at, coalesce(l.created_at, c.created_at))) from owner_referral_credits c left join leads l on l.id = c.lead_id
      where c.referrer_owner_id = p_referrer and c.referred_owner_id = p_referred),
    (select min(k.created_at) from owner_referral_links k where k.referrer_owner_id = p_referrer and k.referred_owner_id = p_referred))
$$;
create function app.owner_referral_counts(p_referrer uuid, p_referred uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(app.local_date(app.owner_referral_made_at(p_referrer, p_referred)) >= (app.settings()).owner_reward_refer_from, false)
$$;
-- when the lead generator found the lead: their own entry (a merged lead keeps the generator's entry time), else the lead
create function app.lead_gen_made_at(p_lead uuid) returns timestamptz
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce((select min(x.created_at) from leads x where (x.id = l.id or x.merged_into = l.id) and x.generated_by = l.generated_by and x.source = 'lead_gen'), l.created_at)
    from leads l where l.id = p_lead
$$;
create function app.lead_gen_counts(p_lead uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(app.local_date(app.lead_gen_made_at(p_lead)) >= (app.settings()).owner_reward_refer_from, false)
$$;
-- when the owner's first insurance invoice was collected (paid, or taken from revenue); null while none is
create function app.owner_first_insurance_paid_at(p_owner uuid) returns timestamptz
language sql stable security definer set search_path = public, app, pg_temp as $$
  select min(coalesce(i.paid_at, i.updated_at)) from owner_invoices i
   where i.owner_id = p_owner and i.status in ('paid', 'deducted')
     and exists (select 1 from owner_invoice_lines x where x.owner_invoice_id = i.id and x.kind in ('first_month_insurance', 'last_month_insurance', 'insurance_fee') and x.amount_cents > 0)
$$;
-- when a lead generator's credit is due: the first insurance invoice collected, and lead_gen_wait_days after signing,
-- whichever is later; null while the invoice is not collected (greatest() would skip a null, so it is checked first)
create function app.lead_gen_due_at(p_owner uuid, p_signed timestamptz) returns timestamptz
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when p_owner is null or p_signed is null or app.owner_first_insurance_paid_at(p_owner) is null then null
              else greatest(app.owner_first_insurance_paid_at(p_owner), p_signed + make_interval(days => (app.settings()).lead_gen_wait_days)) end
$$;

-- ================================================================ 2. owner refers owner
create or replace function app.owner_reward_sync(p_owner uuid, p_now timestamptz default now()) returns void
language plpgsql security definer set search_path = public, app as $$
declare
  s program_settings := app.settings();
  o owners;
  pc promo_codes;
  r record;
  v_renter uuid := app.owner_reward_renter(p_owner);
  v_months integer;
  v_bd date;
  v_year text := to_char(app.local_date(p_now), 'YYYY');
  v_today date := app.local_date(p_now);
  v_this date;
begin
  select * into o from owners where id = p_owner;
  if o.id is null then return; end if;
  if not app.owner_reward_ok(p_owner) then
    update promo_codes set is_active = false where is_active and id in (select promo_code_id from owner_reward_codes where owner_id = p_owner and kind in ('fleet', 'ff'));
    return;
  end if;
  -- the friends-and-family code is the owner's own referral code (the link /r/<code> and the QR carry the same)
  if nullif(btrim(coalesce(o.referral_code, '')), '') is not null and length(btrim(o.referral_code)) >= 3 then
    select p.* into pc from owner_reward_codes c join promo_codes p on p.id = c.promo_code_id where c.owner_id = p_owner and c.kind = 'ff';
    if pc.id is null and not exists (select 1 from promo_codes where code = upper(btrim(o.referral_code))) then
      insert into promo_codes (code, description, percent_bps, once_per_renter, source, company_funded)
      values (upper(btrim(o.referral_code)), 'Friends and family: off a first rental', s.owner_reward_ff_bps, true, 'owner_reward_ff', true) returning * into pc;
      insert into owner_reward_codes (promo_code_id, owner_id, kind) values (pc.id, p_owner, 'ff');
    elsif pc.id is not null and (pc.percent_bps is distinct from s.owner_reward_ff_bps or not pc.is_active) then
      update promo_codes set percent_bps = s.owner_reward_ff_bps, is_active = true where id = pc.id;
    end if;
  end if;
  -- the fleet discount: a code of the owner's own renter account
  pc := null;
  select p.* into pc from owner_reward_codes c join promo_codes p on p.id = c.promo_code_id where c.owner_id = p_owner and c.kind = 'fleet';
  if pc.id is null then
    insert into promo_codes (code, description, percent_bps, once_per_renter, renter_id, source, company_funded, valid_until)
    values (app.rewards_code('OWNER'), 'Owner rewards: off another CarmaCars car while yours is not available', s.owner_reward_fleet_bps, false, v_renter, 'owner_reward_fleet', true, p_now + interval '1 year')
    returning * into pc;
    insert into owner_reward_codes (promo_code_id, owner_id, kind) values (pc.id, p_owner, 'fleet');
  else
    update promo_codes set percent_bps = s.owner_reward_fleet_bps, is_active = true, renter_id = coalesce(renter_id, v_renter), valid_until = greatest(valid_until, p_now + interval '6 months')
     where id = pc.id and (percent_bps is distinct from s.owner_reward_fleet_bps or not is_active or (renter_id is null and v_renter is not null) or valid_until < p_now + interval '6 months');
  end if;
  -- an owner they referred on or after the cutoff (REQ-153), still active with a car still listed, live for
  -- owner_reward_refer_live_days (180: 6 months): the credit, once per referred owner. Earlier referrals earn nothing.
  if s.owner_reward_refer_cents > 0 then
    for r in
      select x.referred, min(l.first_published_at) as live_at, (select coalesce(nullif(btrim(ro.first_name), ''), split_part(ro.legal_name, ' ', 1)) from owners ro where ro.id = x.referred) as who
        from (select referred_owner_id as referred from owner_referral_credits where referrer_owner_id = p_owner and referred_owner_id is not null
              union select referred_owner_id from owner_referral_links where referrer_owner_id = p_owner) x
        join owners ro on ro.id = x.referred and ro.status::text = 'active'
        join vehicles v on v.owner_id = x.referred and v.retired_at is null
        join vehicle_listings l on l.vehicle_id = v.id and l.first_published_at is not null and l.status::text = 'published'
       where x.referred <> p_owner
         and app.owner_referral_counts(p_owner, x.referred)
       group by x.referred
      having min(l.first_published_at) <= p_now - make_interval(days => s.owner_reward_refer_live_days)
    loop
      if app.owner_reward_credit(p_owner, 'refer_owner', r.referred::text, s.owner_reward_refer_cents,
           format('you referred %s (%s credit)', coalesce(r.who, 'an owner'), app.fmt_money(s.owner_reward_refer_cents)),
           format('They have been with CarmaCars %s with a car live. The credit is on your next statement.', app.owner_refer_live_words(s.owner_reward_refer_live_days))) is not null then
        perform app.owner_reward_notify(p_owner, 'refer:' || r.referred, format('%s credit: thank you for the referral', app.fmt_money(s.owner_reward_refer_cents)),
          format('%s has been with CarmaCars %s with a car live, so your %s credit is on your next statement.', coalesce(r.who, 'The owner you referred'), app.owner_refer_live_words(s.owner_reward_refer_live_days), app.fmt_money(s.owner_reward_refer_cents)),
          'See it under Rewards in your owner portal.');
      end if;
    end loop;
  end if;
  -- the milestones: told once when the kit can be redeemed (redeeming is the owner's button)
  v_months := app.owner_reward_months(p_owner);
  if v_months >= s.owner_reward_merch_months and not exists (select 1 from owner_reward_requests q where q.owner_id = p_owner and q.kind = 'merch_kit') then
    perform app.owner_reward_notify(p_owner, 'kit_ready', 'Your CarmaCars merch kit is ready to redeem',
      format('%s months with CarmaCars. Thank you. Press Redeem my merch kit and confirm where to send it.', s.owner_reward_merch_months), 'Under Rewards in your owner portal.');
  end if;
  if v_months >= s.owner_reward_merch_premium_months and not exists (select 1 from owner_reward_requests q where q.owner_id = p_owner and q.kind = 'merch_kit_premium') then
    perform app.owner_reward_notify(p_owner, 'kit_premium_ready', 'Your premium merch kit is ready to redeem',
      format('%s months with CarmaCars. Press Redeem my premium kit and confirm where to send it.', s.owner_reward_merch_premium_months), 'Under Rewards in your owner portal.');
  end if;
  -- the birthday credit: on the day (or the first run after it, within 30 days), once a year
  select d.date_of_birth into v_bd from owner_private_details d where d.owner_id = p_owner;
  if v_bd is not null and s.owner_reward_birthday_cents > 0 then
    v_this := make_date(extract(year from v_today)::integer, extract(month from v_bd)::integer, least(extract(day from v_bd)::integer,
                extract(day from (date_trunc('month', make_date(extract(year from v_today)::integer, extract(month from v_bd)::integer, 1)) + interval '1 month - 1 day'))::integer));
    if v_today >= v_this and v_today < v_this + 30 and not exists (select 1 from owner_reward_codes c where c.owner_id = p_owner and c.kind = 'birthday' and c.period = v_year) then
      insert into promo_codes (code, description, amount_cents, once_per_renter, max_uses, renter_id, source, company_funded, valid_until)
      values (app.rewards_code('BDAY'), format('Owner rewards: %s birthday rental credit', app.fmt_money(s.owner_reward_birthday_cents)), s.owner_reward_birthday_cents, true, 1, v_renter, 'owner_reward_birthday', true,
              p_now + make_interval(days => s.owner_reward_birthday_valid_days))
      returning * into pc;
      insert into owner_reward_codes (promo_code_id, owner_id, kind, period) values (pc.id, p_owner, 'birthday', v_year);
      insert into owner_reward_ledger (owner_id, kind, ref_key, title, detail, amount_cents, promo_code_id)
      values (p_owner, 'birthday', v_year, format('Birthday rental credit: %s', app.fmt_money(s.owner_reward_birthday_cents)),
              format('Code %s, off any rental until %s.', pc.code, app.fmt_day(app.local_date(pc.valid_until))), s.owner_reward_birthday_cents, pc.id)
      on conflict do nothing;
      perform app.owner_reward_notify(p_owner, 'birthday:' || v_year, format('Happy birthday: %s off a rental', app.fmt_money(s.owner_reward_birthday_cents)),
        format('Your code %s takes %s off any CarmaCars rental until %s.', pc.code, app.fmt_money(s.owner_reward_birthday_cents), app.fmt_day(app.local_date(pc.valid_until))),
        'It is under Rewards in your owner portal.');
    end if;
  end if;
end $$;
alter function app.owner_reward_state(uuid) rename to owner_reward_state_pre5250;
create function app.owner_reward_state(p_owner uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app as $$
declare
  s program_settings := app.settings();
  v_out jsonb := app.owner_reward_state_pre5250(p_owner);
begin
  if not coalesce((v_out ->> 'on')::boolean, false) or v_out -> 'refer_owner' is null then return v_out; end if;
  v_out := jsonb_set(v_out, '{refer_owner}', (v_out -> 'refer_owner') || jsonb_build_object(
    'live_words', app.owner_refer_live_words(s.owner_reward_refer_live_days), 'from', s.owner_reward_refer_from,
    'referred', (select coalesce(jsonb_agg(jsonb_build_object('name', coalesce(nullif(btrim(ro.first_name), ''), split_part(ro.legal_name, ' ', 1)),
                     'live_at', (select min(l.first_published_at) from vehicles v join vehicle_listings l on l.vehicle_id = v.id where v.owner_id = ro.id and l.first_published_at is not null),
                     'credited', exists (select 1 from owner_reward_ledger g where g.owner_id = p_owner and g.kind = 'refer_owner' and g.ref_key = ro.id::text),
                     'counts', app.owner_referral_counts(p_owner, ro.id),
                     'active', ro.status::text = 'active') order by ro.created_at), '[]'::jsonb)
                   from owners ro where ro.id in (select referred_owner_id from owner_referral_credits where referrer_owner_id = p_owner and referred_owner_id is not null
                                                  union select referred_owner_id from owner_referral_links where referrer_owner_id = p_owner))));
  return jsonb_set(v_out, '{rules}', coalesce(v_out -> 'rules', '[]'::jsonb) || to_jsonb(format('The %s for referring an owner is for owners referred from %s on, once they have been with CarmaCars %s with a car live.',
    app.fmt_money(s.owner_reward_refer_cents), app.fmt_day(s.owner_reward_refer_from), app.owner_refer_live_words(s.owner_reward_refer_live_days))));
end $$;
select pg_temp.copy_grants('app.owner_reward_state(uuid)'::regprocedure, 'app.owner_reward_state_pre5250(uuid)'::regprocedure);

alter function app.owner_rewards_admin(uuid, jsonb) rename to owner_rewards_admin_pre5250;
create function app.owner_rewards_admin(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app as $$
declare
  s program_settings := app.settings();
  v jsonb := app.owner_rewards_admin_pre5250(p_by, p);
begin
  return jsonb_set(v, '{settings}', coalesce(v -> 'settings', '{}'::jsonb) || jsonb_build_object('refer_from', s.owner_reward_refer_from,
    'refer_live_words', app.owner_refer_live_words(s.owner_reward_refer_live_days)));
end $$;
select pg_temp.copy_grants('app.owner_rewards_admin(uuid, jsonb)'::regprocedure, 'app.owner_rewards_admin_pre5250(uuid, jsonb)'::regprocedure);

-- ================================================================ 3. the lead generator's credit
alter table lead_gen_credits drop constraint lead_gen_credits_status_check;
alter table lead_gen_credits add constraint lead_gen_credits_status_check check (status in ('waiting', 'pending_approval', 'approved', 'paid', 'void'));
alter table lead_gen_credits add column if not exists signed_at timestamptz;
comment on column lead_gen_credits.signed_at is 'REQ-153 (5250): when the owner signed. The credit waits until the first insurance invoice is collected and lead_gen_wait_days have passed since then.';
comment on table lead_gen_credits is 'Owner-lead generators (5134, 5250): the flat amount earned for a lead they entered (from owner_reward_refer_from on) whose owner signed. Waiting until the owner''s first insurance invoice is collected and lead_gen_wait_days have passed, then an Admin approves, voids or marks it paid. One a lead.';

update staff_alert_rules set label = 'An owner you found signed: your lead credit',
       hint = '5250: a lead you entered signed with us; the credit is due once their first insurance invoice is collected, at the earliest a week after signing, and an Admin approves it.'
 where rule = 'lead_gen_closed';
update staff_alert_rules set hint = '5250: an owner a lead generator found paid their first insurance invoice and a week has passed since signing; approve, void or pay the credit on Lead generators.'
 where rule = 'lead_gen_credit_due';

create or replace function app.lead_gen_credit_check(p_lead uuid) returns uuid
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  s program_settings := app.settings();
  l leads;
  v_owner uuid;
  c lead_gen_credits;
  v_due timestamptz;
begin
  select * into l from leads where id = p_lead;
  -- a merged lead's credit goes with the lead it joined (5131 carries generated_by there)
  if l.id is null or l.merged_into is not null or l.generated_by is null or app.is_test_user(l.generated_by) then return null; end if;
  -- REQ-153: only a lead found on or after the cutoff earns the credit
  if not app.lead_gen_counts(l.id) then return null; end if;
  select o.id into v_owner from owners o
   where o.id = l.owner_id or (l.email is not null and lower(o.email) = lower(l.email)) or (app.phone_key(l.phone) is not null and app.phone_key(o.phone) = app.phone_key(l.phone))
   order by (o.id = l.owner_id) desc nulls last limit 1;
  select * into c from lead_gen_credits x where x.lead_id = l.id and x.status <> 'void' order by x.created_at limit 1;
  if c.id is null then
    -- one credit a lead, ever: a voided one is not made again (My owner leads reads one credit a lead)
    if exists (select 1 from lead_gen_credits x where x.lead_id = l.id) then return null; end if;
    if not (l.pipeline_stage in ('signed', 'car_onboarded')
            or (v_owner is not null and exists (select 1 from owner_agreements a where a.owner_id = v_owner and a.kind = 'enrollment' and a.status = 'signed'))) then
      return null;
    end if;
    -- one live credit an owner (or a lead, owner not known): the unique indexes decide, so two signings at once credit once
    insert into lead_gen_credits (lead_id, staff_id, owner_id, amount_cents, status, signed_at, earned_at)
    values (l.id, l.generated_by, v_owner, s.lead_gen_flat_cents, 'waiting', now(), now())
    on conflict do nothing
    returning * into c;
    if c.id is null then return null; end if;
    begin
      perform app.staff_alert('lead_gen_closed', 'lead', l.id, 'credit:' || c.id,
        left(format('%s signed with us: %s for you once their first insurance invoice is paid', coalesce(l.name, 'An owner you found'), app.money_text(c.amount_cents)), 140),
        left(format('It is due when their first insurance invoice is paid, and at the earliest %s days after signing. Then an Admin approves it. My owner leads has every lead you entered.', s.lead_gen_wait_days), 240),
        jsonb_build_object('assigned_to', l.generated_by, 'path_staff', '/staff/my-owner-leads'));
    exception when others then raise warning 'lead credit alert not sent for %: %', l.id, sqlerrm;
    end;
  end if;
  if c.status <> 'waiting' then return c.id; end if;
  if c.owner_id is null and v_owner is not null then
    begin
      update lead_gen_credits set owner_id = v_owner where id = c.id returning * into c;
    exception when unique_violation then
      return c.id;   -- the owner already has a live credit from another lead: this one is never due
    end;
  end if;
  v_due := app.lead_gen_due_at(c.owner_id, c.signed_at);
  if v_due is null or v_due > now() then return c.id; end if;
  update lead_gen_credits set status = 'pending_approval', earned_at = now() where id = c.id and status = 'waiting';
  if not found then return c.id; end if;
  begin
    perform app.staff_alert('lead_gen_closed', 'lead', l.id, 'due:' || c.id,
      left(format('%s paid their first insurance invoice: your %s is due', coalesce(l.name, 'An owner you found'), app.money_text(c.amount_cents)), 140),
      'It waits for an Admin to approve it. My owner leads has every lead you entered.',
      jsonb_build_object('assigned_to', l.generated_by, 'path_staff', '/staff/my-owner-leads'));
    perform app.staff_alert('lead_gen_credit_due', 'lead', l.id, 'credit:' || c.id,
      left(format('Lead credit to approve: %s found %s', coalesce((select u.full_name from users u where u.id = l.generated_by), 'a lead generator'), coalesce(l.name, 'an owner')), 140),
      format('The owner signed and paid their first insurance invoice. Approve, void or mark it paid on Lead generators.'), jsonb_build_object('path_admin', '/admin/lead-generators'));
  exception when others then raise warning 'lead credit alert not sent for %: %', l.id, sqlerrm;
  end;
  return c.id;
end $$;

-- every waiting credit, checked again (hourly, and when an owner's invoice is collected)
create function app.job_lead_gen_credits() returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare r record; n integer := 0;
begin
  for r in select c.lead_id from lead_gen_credits c where c.status = 'waiting' order by c.created_at loop
    begin
      perform app.lead_gen_credit_check(r.lead_id);
      n := n + 1;
    exception when others then raise warning 'lead credit % not checked: %', r.lead_id, sqlerrm;
    end;
  end loop;
  return n;
end $$;

create function app.lead_gen_invoice_trg() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if new.status in ('paid', 'deducted') and old.status is distinct from new.status and exists (select 1 from lead_gen_credits c where c.status = 'waiting') then
    perform app.job_lead_gen_credits();
  end if;
  return null;
end $$;
create trigger owner_invoices_zz_lead_gen after update of status on owner_invoices
  for each row when (new.status in ('paid', 'deducted')) execute function app.lead_gen_invoice_trg();

-- the reads: the cutoff, the wait, and whether each lead counts
alter function app.my_owner_leads(uuid) rename to my_owner_leads_pre5250;
create function app.my_owner_leads(p_by uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  s program_settings := app.settings();
  v jsonb := app.my_owner_leads_pre5250(p_by);
begin
  return v || jsonb_build_object('from', s.owner_reward_refer_from, 'wait_days', s.lead_gen_wait_days,
    'rows', (select coalesce(jsonb_agg(r || jsonb_build_object('counts', app.lead_gen_counts((r ->> 'id')::uuid),
                     'signed_at', (select c.signed_at from lead_gen_credits c where c.lead_id = (r ->> 'id')::uuid and c.status <> 'void' order by c.created_at limit 1)) order by i), '[]'::jsonb)
               from jsonb_array_elements(coalesce(v -> 'rows', '[]'::jsonb)) with ordinality t(r, i)),
    'totals', coalesce(v -> 'totals', '{}'::jsonb) || jsonb_build_object('due_later_cents',
      coalesce((select sum(c.amount_cents) from lead_gen_credits c where c.staff_id = p_by and c.status = 'waiting'), 0)));
end $$;
select pg_temp.copy_grants('app.my_owner_leads(uuid)'::regprocedure, 'app.my_owner_leads_pre5250(uuid)'::regprocedure);

create or replace function app.lead_generators_admin(p_by uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  perform app.assert_admin(p_by);
  return jsonb_build_object('flat_cents', (app.settings()).lead_gen_flat_cents, 'from', (app.settings()).owner_reward_refer_from, 'wait_days', (app.settings()).lead_gen_wait_days,
    'people', coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'name', coalesce(u.full_name, u.email), 'lead_generator', coalesce(sp.lead_generator, false),
                 'leads', (select count(*) from leads l where l.generated_by = u.id),
                 'open', (select count(*) from leads l where l.generated_by = u.id and l.merged_into is null and l.status in ('new', 'contacted', 'qualified') and l.sales_outcome is null),
                 'signed', (select count(*) from lead_gen_credits c where c.staff_id = u.id and c.status <> 'void'),
                 'owed_cents', (select coalesce(sum(c.amount_cents), 0) from lead_gen_credits c where c.staff_id = u.id and c.status = 'approved'),
                 'paid_cents', (select coalesce(sum(c.amount_cents), 0) from lead_gen_credits c where c.staff_id = u.id and c.status = 'paid'))
               order by coalesce(u.full_name, u.email))
             from users u left join staff_profiles sp on sp.user_id = u.id
            where not u.is_test and (coalesce(sp.lead_generator, false) or exists (select 1 from leads l where l.generated_by = u.id))), '[]'::jsonb),
    'candidates', coalesce((select jsonb_agg(jsonb_build_array(u.id, coalesce(u.full_name, u.email)) order by coalesce(u.full_name, u.email))
             from users u join staff_profiles sp on sp.user_id = u.id
            where not u.is_test and not sp.lead_generator and app.user_va_has_sales(u.id)), '[]'::jsonb),
    'credits', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'lead_id', c.lead_id, 'lead', l.name, 'staff', coalesce(u.full_name, u.email), 'amount_cents', c.amount_cents,
                 'status', c.status, 'signed_at', coalesce(c.signed_at, c.earned_at), 'earned_at', c.earned_at, 'paid_at', c.paid_at, 'paid_reference', c.paid_reference, 'note', c.note) order by c.earned_at desc)
             from lead_gen_credits c join leads l on l.id = c.lead_id join users u on u.id = c.staff_id), '[]'::jsonb));
end $$;

-- ================================================================ 4. the credits already there (approved and paid stay as they are)
update lead_gen_credits c set status = 'void', decided_at = now(),
       note = left(format('Closed (REQ-153): the lead was found before %s. The lead credit is for leads found from then on.', app.fmt_day(s.owner_reward_refer_from)), 500)
  from (select (app.settings()).owner_reward_refer_from) s(owner_reward_refer_from)
 where c.status = 'pending_approval' and not app.lead_gen_counts(c.lead_id);
update lead_gen_credits set status = 'waiting', signed_at = coalesce(signed_at, earned_at)
 where status = 'pending_approval';
select app.job_lead_gen_credits();

-- ================================================================ 5. the stored guides say the same (docs/guides/content)
create function pg_temp.refer_words(p text) returns text language sql immutable as $f$
  select replace(replace(replace(replace(p,
    '$100 for referring an owner once the new car has been live 30 days', '$100 for referring an owner once they have been with us 6 months (owners referred from Nov 28, 2026)'),
    'When an owner they found signs, a credit of the amount in Program settings waits here:', 'When an owner they found from Nov 28, 2026 on signs, a credit of the amount in Program settings shows here as waiting. It is due once the first insurance invoice of the owner is paid, and at the earliest 7 days after signing. Then:'),
    'When the owner you referred has had a car live for 30 days, a $100 credit goes on your next statement as its own line.', 'When the owner you referred has been with us 6 months with a car live, a $100 credit goes on your next statement as its own line. This is for owners referred from Nov 28, 2026.'),
    'earn the amount shown for each owner who signs, once an Admin approves it.', 'earn the amount shown for each owner found from Nov 28, 2026 who signs: it is due once their first insurance invoice is paid, at the earliest 7 days after signing, and an Admin approves it.')
$f$;
update guide_sections set
  body_md = pg_temp.refer_words(body_md),
  published_md = pg_temp.refer_words(published_md),
  published_html = pg_temp.refer_words(published_html),
  suggestion_md = pg_temp.refer_words(suggestion_md)
 where coalesce(body_md, '') || coalesce(published_md, '') || coalesce(published_html, '') || coalesce(suggestion_md, '')
       ~ '(once the new car has been live 30 days|When an owner they found signs|has had a car live for 30 days|for each owner who signs, once an Admin)';

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('carmacars-lead-gen-credits', '47 * * * *', $q$select app.job_lead_gen_credits()$q$);
  end if;
end $$;

revoke all on function app.owner_refer_live_words(integer), app.owner_referral_made_at(uuid, uuid), app.owner_referral_counts(uuid, uuid), app.lead_gen_made_at(uuid),
  app.lead_gen_counts(uuid), app.owner_first_insurance_paid_at(uuid), app.lead_gen_due_at(uuid, timestamptz), app.job_lead_gen_credits(), app.lead_gen_invoice_trg(),
  app.owner_reward_state_pre5250(uuid), app.owner_rewards_admin_pre5250(uuid, jsonb), app.my_owner_leads_pre5250(uuid) from public, anon, authenticated;
grant execute on function app.owner_refer_live_words(integer), app.owner_referral_made_at(uuid, uuid), app.owner_referral_counts(uuid, uuid), app.lead_gen_made_at(uuid),
  app.lead_gen_counts(uuid), app.owner_first_insurance_paid_at(uuid), app.lead_gen_due_at(uuid, timestamptz), app.job_lead_gen_credits(), app.lead_gen_invoice_trg(),
  app.owner_reward_state_pre5250(uuid), app.owner_rewards_admin_pre5250(uuid, jsonb), app.my_owner_leads_pre5250(uuid) to service_role;
