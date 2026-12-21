-- 6263: Mark a rental agreement signed from the renter's screenshot (REQ-838, owner Dec 6/7: renters who could not finish
-- signing (REQ-671) sent Quo screenshots instead; "mark it as signed"). SCHEMA_MARKER 6263. No applied migration is edited.
-- Every agreement is signed in the portal (REQ-720): this is the one Admin-only exception, for a renter who showed the
-- signed agreement (or the failing signing page) in a screenshot. It records:
--   * the evidence file (the screenshot, private storage) and its SHA-256, in agreement_signoff_evidence;
--   * who marked it and when, and why (booking event "agreement_signed", metadata screenshot = true);
--   * a signature record with method 'staff_screenshot' (never "drawn" or "typed": nobody drew or typed it here).
-- It sends nothing to the renter. The booking then follows the same rules as after a signature: a booking already paid
-- (paid before signing, 0185) is countersigned now; one still waiting for payment is countersigned on payment.
-- The connector tool is not added: the screenshot is a file the Admin attaches on the booking page.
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

-- ================================================================ 1. the evidence
create table agreement_signoff_evidence (
  id                  uuid primary key default gen_random_uuid(),
  booking_id          uuid not null references bookings (id) on delete cascade,
  agreement_id        uuid not null references rental_agreements (id) on delete cascade,
  signature_record_id uuid not null references signature_records (id),
  evidence_path       text not null check (evidence_path ~ '^bookings/[0-9a-f-]{36}/signoff/[0-9a-f-]{36}\.(png|jpg|webp)$'),
  evidence_sha256     text not null check (evidence_sha256 ~ '^[0-9a-f]{64}$'),
  evidence_mime       text not null,
  note                text,
  marked_by           uuid not null references users (id),
  marked_at           timestamptz not null default now()
);
create index agreement_signoff_evidence_booking_idx on agreement_signoff_evidence (booking_id);
create index agreement_signoff_evidence_agreement_idx on agreement_signoff_evidence (agreement_id);
create index agreement_signoff_evidence_signature_idx on agreement_signoff_evidence (signature_record_id);
alter table agreement_signoff_evidence enable row level security;
revoke all on agreement_signoff_evidence from public, anon, authenticated;
grant all on agreement_signoff_evidence to service_role;
create policy admin_all on agreement_signoff_evidence for all to authenticated using (app.is_admin()) with check (app.is_admin());
create trigger audit_agreement_signoff_evidence after insert or update or delete on agreement_signoff_evidence for each row execute function app.audit_row();
comment on table agreement_signoff_evidence is 'REQ-838 (6263): a rental agreement marked signed by an Admin from the renter''s screenshot: the file, who and when.';

-- ================================================================ 2. the action
create function app.agreement_mark_signed_screenshot(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  a rental_agreements;
  g rental_agreement_signers;
  c rental_agreement_companions;
  pa booking_partner_agreements;
  v_note text := nullif(btrim(coalesce(p ->> 'note', '')), '');
  v_path text := p #>> '{evidence,path}';
  v_sha text := lower(coalesce(p #>> '{evidence,sha256}', ''));
  v_mime text := coalesce(nullif(p #>> '{evidence,mime}', ''), 'image/png');
  v_who text := coalesce((select full_name from users where id = p_by), 'An Admin');
  v_rec uuid;
  v_text text;
  v_paid boolean;
begin
  if p_by is null or not app.user_is_admin(p_by) then raise exception 'Only an Admin marks an agreement signed from a screenshot' using errcode = '42501'; end if;
  select * into b from bookings
   where id::text = p ->> 'booking' or booking_number = upper(btrim(coalesce(p ->> 'booking', ''))) for update;
  if b.id is null then raise exception 'Booking not found' using errcode = 'P0002'; end if;
  if v_note is null or length(v_note) < 5 then raise exception 'Write what the screenshot shows (5 characters or more)' using errcode = '22023'; end if;
  if v_sha !~ '^[0-9a-f]{64}$' or coalesce(v_path, '') !~ ('^bookings/' || b.id || '/signoff/[0-9a-f-]{36}\.(png|jpg|webp)$') then
    raise exception 'Attach the renter''s screenshot' using errcode = '22023';
  end if;
  if b.status not in ('pending_payment', 'confirmed') then
    raise exception 'Booking % is %: revive or reopen it first', b.booking_number, replace(b.status::text, '_', ' ') using errcode = '23514';
  end if;
  select * into a from rental_agreements where booking_id = b.id and status = 'open' order by opened_at desc limit 1 for update;
  if a.id is null then raise exception 'There is no open rental agreement on % (it is signed already, or not made yet)', b.booking_number using errcode = '23514'; end if;
  select * into g from rental_agreement_signers where agreement_id = a.id and signer_role = 'renter' and signed_at is null for update;
  if g.id is null then raise exception 'The renter has signed this agreement already' using errcode = '23514'; end if;

  v_paid := app.booking_paid_unsigned(b);
  v_text := format('Marked signed by %s on %s from the renter''s screenshot (%s): %s', v_who, to_char(app.local_date(now()), 'YYYY-MM-DD'), 'file on record', v_note);
  insert into signature_records (signature_request_id, signer_role, signer_user_id, signer_name, signer_email, status, signed_at, method,
                                 typed_name, consent_text, document_sha256)
  values (a.signature_request_id, 'renter', g.user_id, g.signer_name, g.signer_email, 'signed', now(), 'staff_screenshot',
          g.signer_name, v_text, a.document_sha256)
  returning id into v_rec;
  update rental_agreement_signers set signature_record_id = v_rec, signed_at = now() where id = g.id;
  update rental_agreements set status = 'signed', renter_signed_at = now() where id = a.id;
  update signature_requests set status = 'partially_signed' where id = a.signature_request_id;
  -- the Blind Spot companion and each partner agreement of the same signing, signed with it
  update rental_agreement_companions set status = 'signed', renter_signed_at = now(), renter_record_id = v_rec
   where rental_agreement_id = a.id and status = 'open';
  update booking_partner_agreements set status = 'signed', renter_signed_at = now(), renter_record_id = v_rec
   where rental_agreement_id = a.id and status = 'open';

  insert into agreement_signoff_evidence (booking_id, agreement_id, signature_record_id, evidence_path, evidence_sha256, evidence_mime, note, marked_by)
  values (b.id, a.id, v_rec, v_path, v_sha, v_mime, v_note, p_by);
  perform app.log_booking_event(b.id, 'agreement_signed', b.status::text, b.status::text, a.offer_version,
    format('%s marked the agreement signed from the renter''s screenshot: %s', v_who, v_note), p_by, 'staff',
    jsonb_build_object('agreement_id', a.id, 'signer_id', g.id, 'signer_role', 'renter', 'signer_name', g.signer_name,
                       'signature_record_id', v_rec, 'screenshot', true, 'evidence_path', v_path));
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
  values (p_by, 'agreement_mark_signed_screenshot', 'bookings', b.id::text, jsonb_build_object('agreement_id', a.id, 'signature_record_id', v_rec, 'evidence_path', v_path, 'note', v_note));
  -- paid before signing: CarmaCars countersigns now (0185); otherwise it does when the amount due is paid
  if v_paid then perform app.manual_agreement_complete(b.id); end if;
  return jsonb_build_object('booking_id', b.id, 'booking_number', b.booking_number, 'signature_record_id', v_rec,
                            'agreement_status', (select status from rental_agreements where id = a.id));
end $$;
revoke all on function app.agreement_mark_signed_screenshot(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.agreement_mark_signed_screenshot(uuid, jsonb) to service_role;
comment on function app.agreement_mark_signed_screenshot(uuid, jsonb) is 'REQ-838 (6263): an Admin marks the renter''s open rental agreement signed from a screenshot; evidence kept, who and when logged, nothing sent to the renter.';

-- ================================================================ 3. the door
alter function app.door(uuid, text, text, text, jsonb) rename to door_pre6263;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if p_call = 'ops_do' and p_name = 'agreement_mark_signed_screenshot' then
    perform app.door_begin(p_user, p_aal);
    return app.agreement_mark_signed_screenshot(p_user, coalesce(p, '{}'::jsonb));
  end if;
  return app.door_pre6263(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre6263(uuid, text, text, text, jsonb)'::regprocedure);
