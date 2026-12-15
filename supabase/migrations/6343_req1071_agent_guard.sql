-- 6343 (REQ-1071): hard guardrails for the role agents, checked by the database for every connector call, not only in the agent's prompt.
-- An agent key is a key of a user that is some agent_roles.user_id. For such a key the call is refused when
--   (a) the tool is one no agent role has: money out, refunds, deposits, payments, cancellations, deletions, offers sent or booked, settings,
--       staff and access, owner terms, hiring, publishing or unlisting cars, rates and fees, sending to insurers or owners, company documents; or
--   (b) the agent is the General Admin agent (role admin) and the call carries confirm: true. Its writes are previews only; a person confirms.
-- Returns the refusal in plain words, or null when the call may go on. The website calls it before every tools/call.
create function app.agent_guard(p_hash text, p_tool text, p_confirm boolean) returns text
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare v_role text;
begin
  select ar.role into v_role from api_keys k join agent_roles ar on ar.user_id = k.user_id where k.key_hash = p_hash and k.revoked_at is null limit 1;
  if v_role is null then return null; end if;
  if p_tool = any (array['record_payment', 'void_payment', 'move_deposit', 'apply_credit', 'waive_deposit', 'waive_deposit_decide',
      'etransfer_check', 'airwallex_record_paid', 'airwallex_payment_link', 'airwallex_import_payouts', 'cancel_booking', 'cancel_pay_link', 'book_offer_now', 'revive_booking', 'set_setting', 'set_staff_functions', 'rename_staff', 'end_staff_access', 'restore_staff_access',
      'verify_staff_pay_details', 'approve_onboarding', 'reject_onboarding', 'hire_applicant', 'set_onboarding_method', 'change_owner_terms', 'issue_owner_invoice', 'void_owner_invoice',
      'send_owner_agreement_reminder', 'resend_owner_invoice', 'pay_combined_invoice', 'issue_combined_invoice', 'void_combined_invoice', 'insurer_invoice_send', 'insurer_invoice_edit',
      'insurer_rental_create', 'insurer_rental_update', 'insurer_rental_extend', 'set_car_rates', 'set_car_fee', 'publish_car', 'unlist_car', 'add_car',
      'change_signin_email', 'change_booking_fees', 'change_coverage', 'add_return_charge', 'licence_let_go', 'company_document_upload', 'townhall_set_call_url', 'dispute_pack_mark_submitted',
      'override_handover', 'override_fee_evidence', 'allow_booking_overlap', 'set_invoice_collect_by', 'set_invoice_deduct_from', 'set_owner_payout_choice', 'fleet_lease_car_set']) then
    return 'This tool is not allowed for an agent: a person does it in Admin.';
  end if;
  if v_role = 'admin' and coalesce(p_confirm, false) then
    return 'The General Admin agent can only preview. Hand the preview back so a person confirms it.';
  end if;
  return null;
end $$;

create function public.server_agent_guard(p_hash text, p_tool text, p_confirm boolean) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$ select app.agent_guard(p_hash, p_tool, p_confirm) $$;

revoke all on function app.agent_guard(text, text, boolean), public.server_agent_guard(text, text, boolean) from public, anon, authenticated;
grant execute on function app.agent_guard(text, text, boolean), public.server_agent_guard(text, text, boolean) to service_role;
