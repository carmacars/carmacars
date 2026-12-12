-- 6549 (REQ-1028, finishes REQ-689 "Remove services we no longer use: Stripe, Helcim and other remnants"; found still live
-- by the Dec 12 live audit). Stripe closed the account and Helcim rejected us; Airwallex is the card processor.
-- Removed: the Helcim adapter's store (helcim_intents, helcim_calls and their server calls, the hold plan), the nightly list
-- of unlinked Stripe payments (stripe_unlinked, stripe_unlinked_checks, its reads, its job and its Money door), the Stripe
-- site check (uptime_checks 'stripe', its alert delay) and the phone-order card setting (program_settings.stripe_moto_enabled,
-- program_settings.uptime_stripe_alert_minutes). No statement, invoice or report reads these tables: past payments stay in
-- payments and payment_processor_details, untouched. "Link a payment" (link_stripe_payment, server_stripe_link_untied)
-- stays: it links Airwallex payments today; only its line that cleared the Stripe list goes.
-- Every function below is patched from its live definition (a database built from every migration).
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '6549: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ 1. Helcim
-- the payment trigger keeps naming the provider of old rows; the Helcim hold-as-charge lookup goes with its table
select from pg_temp.patch_fn('app.processor_details_after()'::regprocedure,
  $o$  if new.processor = 'helcim' and exists (select 1 from helcim_intents h where h.id = new.processor_payment_id and h.held_as_charge) then
    update deposits set held_as_charge = true, hold_expires_at = null, hold_expiry_from_bank = false where hold_payment_id = new.payment_id and not held_as_charge;
  end if;
$o$, '');
-- the connector's three Helcim tools (removed from the tool list by REQ-689): every tool goes on to the next layer, which refuses an unknown one
create or replace function app.api_call_pre3730(p_hash text, p_tool text, p_args jsonb, p_client text default null)
returns jsonb language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  return app.api_call_pre3710(p_hash, p_tool, p_args, p_client);
end $$;
drop function public.server_helcim_intent_get(text);
drop function public.server_helcim_intent_find(jsonb);
drop function public.server_helcim_intent_put(jsonb);
drop function public.server_helcim_intent_open(text, bigint, timestamptz);
drop function public.server_helcim_call_get(text);
drop function public.server_helcim_call_put(text, jsonb);
drop function public.server_helcim_known(bigint[]);
drop function public.server_helcim_hold_plan(uuid, integer);
drop function app.helcim_hold_plan(uuid, integer);
drop table helcim_calls;
drop table helcim_intents;

-- ================================================================ 2. the nightly list of unlinked Stripe payments
select from pg_temp.patch_fn('app.door_pre1106(uuid,text,text,text,jsonb)'::regprocedure,
  $o$  if (p_call = 'ops_read' and p_name = 'stripe_unlinked') or (p_call = 'ops_do' and p_name = 'stripe_unlinked_dismiss') then
    if coalesce(p, '{}'::jsonb) ? '_va' then perform set_config('app.va_active', coalesce(p ->> '_va', ''), true); end if;
    perform app.door_begin(p_user, p_aal);
    return case p_name when 'stripe_unlinked' then app.stripe_unlinked_read(p_user, p_) else app.stripe_unlinked_dismiss(p_user, p_) end;
  end if;
$o$, '');
select from pg_temp.patch_fn('app.server_jobs_due_pre1202()'::regprocedure,
  $o$  if app.stripe_unlinked_due() then j := j || jsonb_build_object('deposits', true, 'stripe_unlinked', true); end if;
$o$, '');
select from pg_temp.patch_fn('app.link_stripe_payment(uuid,jsonb)'::regprocedure,
  $o$  -- off the nightly list
  delete from stripe_unlinked where intent_id = v_intent or (v_charge is not null and charge_id = v_charge);
$o$, '');
select from pg_temp.patch_fn('public.server_stripe_link_untied(uuid,uuid,jsonb)'::regprocedure,
  $o$    delete from stripe_unlinked where intent_id = v_intent or (v_charge is not null and charge_id = v_charge);
$o$, '');
drop function public.server_stripe_unlinked_save(jsonb);
drop function public.server_stripe_unlinked_due();
drop function app.stripe_unlinked_read(uuid, jsonb);
drop function app.stripe_unlinked_dismiss(uuid, jsonb);
drop function app.stripe_unlinked_due();
drop table stripe_unlinked;
drop table stripe_unlinked_checks;

-- ================================================================ 3. the Stripe site check and the retired card settings
select from pg_temp.patch_fn('app.uptime_internal_pre3410(timestamptz)'::regprocedure,
  $o$  -- Stripe: events that failed to process in the last hour (Stripe retries; a later success clears the error)
  select count(*) into v_stripe from webhook_events where provider = 'stripe' and error is not null and received_at > p_now - interval '1 hour';
  v_out := v_out || jsonb_build_object('stripe', app.uptime_record('stripe', v_stripe = 0, null, null,
    case when v_stripe = 0 then 'No failed Stripe event in the last hour' else format('%s Stripe events failed to process in the last hour', v_stripe) end, p_now));
$o$, '');
select from pg_temp.patch_fn('app.uptime_notify(timestamptz)'::regprocedure,
  $o$ when r.key = 'stripe' then ps.uptime_stripe_alert_minutes$o$, '');
select from pg_temp.patch_fn('app.site_health_pre0096(uuid)'::regprocedure,
  $o$'stripe_minutes', ps.uptime_stripe_alert_minutes, $o$, '');
select from pg_temp.patch_fn('app.booking_money_pre0203(uuid,jsonb)'::regprocedure,
  $o$    'moto', s.stripe_moto_enabled,
$o$, '');
-- its results, probes and alerts go with it (on delete cascade)
delete from uptime_checks where key = 'stripe';

alter table program_settings drop column stripe_moto_enabled, drop column uptime_stripe_alert_minutes;
-- the transaction's cached settings row (0827) has the old shape
select set_config('app.settings_gen', gen_random_uuid()::text, true);
