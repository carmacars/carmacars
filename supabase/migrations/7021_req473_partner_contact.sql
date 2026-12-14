-- 7021 (REQ-473). The owner (Nov 8): "are all portal people able to change their emails/passwords/numbers/names?" Renters,
-- owners (rental partners included, in the owner portal), staff and investors change them on their profile. A referral
-- partner's page (/partners/portal/[id]/[key], 0164) has no sign-in, so no password, but it had no way to change the contact
-- name, phone or email either. Now:
--   1. public.server_partner_contact_of(partner): the contact name, phone and email, and a new email waiting for its confirmation.
--   2. public.server_partner_contact_save(partner, p): the name and the phone change at once; a new email waits
--      (referral_partners.pending_email) and a confirmation link goes to that address (partner_email_confirm). Audited.
--   3. public.server_partner_email_confirm(token): the link's token makes the new email the partner's; a token is used once
--      and lasts 3 days. Returns the partner and the link version, so the page can open again.
-- Server only (service_role): the web action and the app route check the page's signed link first (loadPortal).
set local check_function_bodies = off;

alter table referral_partners
  add column if not exists pending_email text check (pending_email is null or (length(pending_email) <= 254 and pending_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
  add column if not exists pending_email_token uuid,
  add column if not exists pending_email_at timestamptz;
comment on column referral_partners.pending_email is 'REQ-473 (7021): a new contact email the partner typed on their page, waiting for the link sent to it (pending_email_token, 3 days).';
create unique index if not exists referral_partners_pending_email_token on referral_partners (pending_email_token) where pending_email_token is not null;

create function public.server_partner_contact_of(p_partner uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object('contact_name', r.contact_name, 'phone', r.phone, 'email', r.email,
           'pending_email', case when r.pending_email_at > now() - interval '3 days' then r.pending_email end)
    from referral_partners r where r.id = p_partner
$$;

create function public.server_partner_contact_save(p_partner uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r referral_partners;
  v_name text := nullif(btrim(coalesce(p ->> 'contact_name', '')), '');
  v_phone text := nullif(btrim(coalesce(p ->> 'phone', '')), '');
  v_email text := lower(nullif(btrim(coalesce(p ->> 'email', '')), ''));
  v_token uuid;
begin
  select * into r from referral_partners where id = p_partner for update;
  if r.id is null then raise exception 'Partner not found' using errcode = 'P0002'; end if;
  if v_name is null or length(v_name) > 120 then raise exception 'Enter your name (up to 120 characters)' using errcode = '22023'; end if;
  if v_phone is not null and v_phone !~ '^\+[1-9]\d{6,14}$' then raise exception 'Enter the phone number with its country code, for example +1 647 555 0123' using errcode = '22023'; end if;
  if v_email is not null and (length(v_email) > 254 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') then raise exception 'Enter a valid email address' using errcode = '22023'; end if;
  update referral_partners set contact_name = v_name, phone = v_phone, updated_at = now() where id = p_partner;
  if v_email is not null and v_email is distinct from lower(coalesce(r.email, '')) then
    v_token := gen_random_uuid();
    update referral_partners set pending_email = v_email, pending_email_token = v_token, pending_email_at = now() where id = p_partner;
    insert into notification_outbox (code, category, priority, audience, to_address, to_name, entity, entity_id, payload, missing_variables, dedupe_key, status, send_after)
    values ('partner_email_confirm', 'transactional', 1, 'partner', v_email, v_name, 'referral_partner', p_partner,
            jsonb_build_object('first_name', split_part(v_name, ' ', 1), 'partner_name', r.business_name,
              'confirm_url', rtrim(coalesce((app.settings()).notify_base_url, 'https://carmacars.ca'), '/') || '/api/partner-email-confirm?t=' || v_token),
            '{}'::text[], 'partner_email_confirm:' || v_token, 'queued', now());
  end if;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
  values (null, 'partner_contact_saved', 'referral_partners', p_partner::text,
          jsonb_build_object('contact_name_changed', v_name is distinct from r.contact_name, 'phone_changed', v_phone is distinct from r.phone, 'email_waiting', v_token is not null));
  return public.server_partner_contact_of(p_partner);
end $$;

create function public.server_partner_email_confirm(p_token uuid) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare r referral_partners;
begin
  select * into r from referral_partners where pending_email_token = p_token for update;
  if r.id is null or r.pending_email_at <= now() - interval '3 days' then return null; end if;
  update referral_partners set email = r.pending_email, pending_email = null, pending_email_token = null, pending_email_at = null, updated_at = now() where id = r.id;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
  values (null, 'partner_email_confirmed', 'referral_partners', r.id::text, jsonb_build_object('email', r.email), jsonb_build_object('email', r.pending_email));
  return jsonb_build_object('partner', r.id, 'portal_version', r.portal_version);
end $$;

insert into notification_catalogue (code, audience, also_sent_to, category, is_digest, digest_slot, from_address, reply_to,
    subject, preheader, timing, trigger_text, replaces_template, link_path, variables, template_html, template_text) values
  ('partner_email_confirm', 'partner', '{}'::text[], 'transactional', false, null, 'CarmaCars <hello@carmacars.ca>', 'contact@carmacars.ca',
   'Confirm your new email for CarmaCars', 'Press the button to use this address for your partner page.', 'Immediate',
   'REQ-473 (7021): a referral partner typed a new contact email on their partner page. Sent to the new address; the change waits until the link is pressed (3 days).',
   null, null, '[{"name":"company_address","type":"string","global":true},{"name":"confirm_url","type":"url"},{"name":"contact_email","type":"string","global":true},{"name":"first_name","type":"string"},{"name":"instagram_url","type":"url","global":true},{"name":"opening_hours","type":"string","global":true},{"name":"partner_name","type":"string"},{"name":"reply_time","type":"string","global":true},{"name":"support_phone","type":"string","global":true},{"name":"tiktok_url","type":"url","global":true}]'::jsonb,
   'templates/partner_email_confirm.html', 'templates/partner_email_confirm.txt')
on conflict (code) do nothing;

update notification_catalogue set emitted_by = 'public.server_partner_contact_save (7021): a partner changes their email on their portal; the link confirms the new address'
 where code = 'partner_email_confirm';
revoke all on function public.server_partner_contact_of(uuid), public.server_partner_contact_save(uuid, jsonb), public.server_partner_email_confirm(uuid) from public, anon, authenticated;
grant execute on function public.server_partner_contact_of(uuid), public.server_partner_contact_save(uuid, jsonb), public.server_partner_email_confirm(uuid) to service_role;
