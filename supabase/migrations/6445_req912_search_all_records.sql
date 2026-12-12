-- 6445 (REQ-912, Abbas Dec 12 2026): "the search feature needs to include owners and EVERYTHING in the database, not just renters".
-- app.admin_search (Admin only, assert_admin in the base function) now also finds: bookings by renter name, email, phone and plate (requests and
-- offers are bookings, so they show their status), owner invoices, owner statements, payouts, claims, incidents, insurance replacements, e-Transfer
-- receipts, expenses, tolls and tickets, messages, documents and company documents, and To dos. Owners, partners, investors, staff, leads,
-- applicants, cars and renters were added in 6444 and the older function. One wrapper, same grants.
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

alter function app.admin_search(uuid, text) rename to admin_search_pre6445;
create function app.admin_search(p_admin uuid, p_q text) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v jsonb := app.admin_search_pre6445(p_admin, p_q);
  q text := btrim(coalesce(p_q, ''));
  l text;
  n text;
  d text;
  g jsonb;
begin
  if length(q) < 2 then return v; end if;
  l := '%' || replace(replace(replace(lower(q), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  n := upper(regexp_replace(q, '[^A-Za-z0-9]', '', 'g'));
  d := nullif(regexp_replace(q, '\D', '', 'g'), '');
  if length(d) < 3 then d := null; end if;
  -- the old Bookings group only knew the number: it is replaced by one that also knows who rented, their contact and the plate
  select coalesce(jsonb_agg(x), '[]'::jsonb) into g from jsonb_array_elements(v -> 'groups') x where x ->> 'key' <> 'bookings';
  g := jsonb_build_array(
    jsonb_build_object('key', 'bookings', 'label', 'Bookings, requests and offers', 'rows', coalesce((select jsonb_agg(x) from (
        select jsonb_build_object('title', b.booking_number, 'sub', concat_ws(' · ', r.legal_name, app.vehicle_name(b.vehicle_id), replace(b.status::text, '_', ' ')),
                                  'href', '/admin/bookings/' || b.booking_number) x
          from bookings b left join renters r on r.id = b.renter_id left join vehicles v on v.id = b.vehicle_id
         where (n <> '' and upper(regexp_replace(b.booking_number, '[^A-Za-z0-9]', '', 'g')) like '%' || n || '%') or lower(coalesce(b.agreement_number, '')) like l
            or lower(coalesce(r.legal_name, '')) like l or lower(coalesce(r.email, '')) like l
            or (d is not null and regexp_replace(coalesce(r.mobile, ''), '\D', '', 'g') like '%' || d || '%')
            or (n <> '' and upper(regexp_replace(coalesce(v.plate, ''), '[^A-Za-z0-9]', '', 'g')) like '%' || n || '%')
         order by b.pickup_at desc limit 8) s), '[]'::jsonb)))
    || g
    || jsonb_build_array(
    jsonb_build_object('key', 'owner_invoices', 'label', 'Owner invoices', 'rows', coalesce((select jsonb_agg(x) from (
        select jsonb_build_object('title', i.invoice_number, 'sub', concat_ws(' · ', o.legal_name, replace(i.status::text, '_', ' '), i.title), 'href', '/admin/invoices/' || i.invoice_number) x
          from owner_invoices i join owners o on o.id = i.owner_id
         where lower(i.invoice_number) like l or lower(coalesce(i.title, '')) like l or lower(o.legal_name) like l
         order by i.created_at desc limit 8) s), '[]'::jsonb)),
    jsonb_build_object('key', 'owner_statements', 'label', 'Owner statements', 'rows', coalesce((select jsonb_agg(x) from (
        select jsonb_build_object('title', st.statement_number, 'sub', concat_ws(' · ', o.legal_name, to_char(st.statement_month, 'YYYY-MM'), replace(st.status::text, '_', ' ')), 'href', '/admin/statements/' || st.id) x
          from owner_statements st join owners o on o.id = st.owner_id
         where lower(st.statement_number) like l or lower(o.legal_name) like l
         order by st.statement_month desc limit 8) s), '[]'::jsonb)),
    jsonb_build_object('key', 'payouts', 'label', 'Payouts', 'rows', coalesce((select jsonb_agg(x) from (
        select jsonb_build_object('title', concat_ws(' · ', coalesce(o.legal_name, i.legal_name, su.full_name, replace(p.payee_type::text, '_', ' ')), to_char(p.amount_cents / 100.0, 'FM$999,999,990.00')),
                                  'sub', concat_ws(' · ', replace(p.kind::text, '_', ' '), replace(p.status::text, '_', ' '), p.scheduled_for::text, p.reference), 'href', '/admin/payouts') x
          from payouts p left join owners o on o.id = p.owner_id left join investors i on i.id = p.investor_id left join users su on su.id = p.staff_user_id
         where lower(coalesce(p.reference, '')) like l or lower(coalesce(o.legal_name, '')) like l or lower(coalesce(i.legal_name, '')) like l or lower(coalesce(su.full_name, '')) like l
         order by p.created_at desc limit 8) s), '[]'::jsonb)),
    jsonb_build_object('key', 'claims', 'label', 'Claims and incidents', 'rows', coalesce((select jsonb_agg(x) from (
        select jsonb_build_object('title', c.claim_number, 'sub', concat_ws(' · ', app.vehicle_name(c.vehicle_id), replace(c.status::text, '_', ' '), c.insurer_claim_ref), 'href', '/admin/incidents/' || c.incident_id) x
          from claims c where lower(c.claim_number) like l or lower(coalesce(c.insurer_claim_ref, '')) like l
         union all
        select jsonb_build_object('title', n.incident_number, 'sub', concat_ws(' · ', replace(n.kind::text, '_', ' '), app.vehicle_name(n.vehicle_id), replace(n.status::text, '_', ' ')), 'href', '/admin/incidents/' || n.id)
          from incidents n where lower(n.incident_number) like l or lower(coalesce(n.police_report_number, '')) like l
         limit 8) s), '[]'::jsonb)),
    jsonb_build_object('key', 'insurance_replacements', 'label', 'Insurance replacements', 'rows', coalesce((select jsonb_agg(x) from (
        select jsonb_build_object('title', b.booking_number, 'sub', concat_ws(' · ', ins.name, r.legal_name, replace(b.status::text, '_', ' '), f.claim_number), 'href', '/admin/insurance-replacements/' || b.booking_number) x
          from bookings b join insurers ins on ins.id = b.insurer_id left join renters r on r.id = b.renter_id
          left join lateral (select claim_number from insurer_invoices where booking_id = b.id order by created_at desc limit 1) f on true
         where b.bill_to <> 'renter'
           and (lower(ins.name) like l or lower(coalesce(r.legal_name, '')) like l or lower(coalesce(f.claim_number, '')) like l or lower(b.booking_number) like l)
         order by b.pickup_at desc limit 8) s), '[]'::jsonb)),
    jsonb_build_object('key', 'receipts', 'label', 'e-Transfer receipts', 'rows', coalesce((select jsonb_agg(x) from (
        select jsonb_build_object('title', concat_ws(' · ', e.receipt_number, to_char(e.amount_cents / 100.0, 'FM$999,999,990.00')),
                                  'sub', concat_ws(' · ', e.sender_name, replace(e.status::text, '_', ' '), e.memo), 'href', '/admin/reconciliation') x
          from etransfer_receipts e
         where lower(coalesce(e.receipt_number, '')) like l or lower(coalesce(e.sender_name, '')) like l or lower(coalesce(e.memo, '')) like l or lower(coalesce(e.ref, '')) like l
         order by e.sent_at desc nulls last limit 8) s), '[]'::jsonb)),
    jsonb_build_object('key', 'expenses', 'label', 'Expenses', 'rows', coalesce((select jsonb_agg(x) from (
        select jsonb_build_object('title', coalesce(nullif(e.description, ''), e.category), 'sub', concat_ws(' · ', e.expense_on::text, to_char(e.amount_cents / 100.0, 'FM$999,999,990.00'), e.category), 'href', '/admin/expenses') x
          from company_expenses e where e.voided_at is null and (lower(coalesce(e.description, '')) like l or lower(e.category) like l)
         order by e.expense_on desc limit 8) s), '[]'::jsonb)),
    jsonb_build_object('key', 'tolls', 'label', 'Tolls and tickets', 'rows', coalesce((select jsonb_agg(x) from (
        select jsonb_build_object('title', coalesce(t.notice_number, t.external_ref, 'Toll notice'), 'sub', concat_ws(' · ', t.authority, t.plate, replace(t.status::text, '_', ' ')), 'href', '/admin/tolls/' || t.id) x
          from toll_tickets t
         where lower(coalesce(t.notice_number, '')) like l or lower(coalesce(t.external_ref, '')) like l or lower(coalesce(t.authority, '')) like l
            or (n <> '' and upper(regexp_replace(coalesce(t.plate, ''), '[^A-Za-z0-9]', '', 'g')) like '%' || n || '%')
         order by t.created_at desc limit 8) s), '[]'::jsonb)),
    jsonb_build_object('key', 'messages', 'label', 'Messages and emails', 'rows', coalesce((select jsonb_agg(x) from (
        select jsonb_build_object('title', coalesce(nullif(m.subject, ''), left(m.body, 60), 'Message'), 'sub', concat_ws(' · ', m.channel::text, m.direction::text, m.to_address, m.occurred_at::date::text),
                                  'href', case when m.booking_id is not null then '/admin/bookings/' || (select booking_number from bookings where id = m.booking_id) else '/admin/messages' end) x
          from messages m
         where lower(coalesce(m.subject, '')) like l or lower(coalesce(m.to_address, '')) like l or lower(coalesce(m.body, '')) like l
         order by m.occurred_at desc limit 8) s), '[]'::jsonb)),
    jsonb_build_object('key', 'documents', 'label', 'Documents', 'rows', coalesce((select jsonb_agg(x) from (
        select jsonb_build_object('title', cd.title, 'sub', concat_ws(' · ', replace(cd.kind::text, '_', ' '), 'company document'), 'href', '/admin/company-documents/' || cd.id) x
          from company_documents cd where cd.archived_at is null and (lower(cd.title) like l or lower(coalesce(cd.notes, '')) like l)
         union all
        select jsonb_build_object('title', dc.title, 'sub', replace(dc.kind::text, '_', ' '), 'href', '/admin/documents/' || dc.id)
          from documents dc where dc.removed_at is null and dc.purged_at is null and lower(coalesce(dc.title, '')) like l
         limit 8) s), '[]'::jsonb)),
    jsonb_build_object('key', 'todos', 'label', 'To dos', 'rows', coalesce((select jsonb_agg(x) from (
        select jsonb_build_object('title', t.title, 'sub', concat_ws(' · ', replace(t.queue::text, '_', ' '), replace(t.status::text, '_', ' '), t.due_at::date::text), 'href', '/admin/tasks?queue=' || t.queue) x
          from tasks t where lower(t.title) like l or lower(coalesce(t.detail, '')) like l
         order by (t.status::text not in ('done', 'completed', 'cancelled')) desc, t.created_at desc limit 8) s), '[]'::jsonb)),
    jsonb_build_object('key', 'referral_partners', 'label', 'Referral partners', 'rows', coalesce((select jsonb_agg(x) from (
        select jsonb_build_object('title', coalesce(rp.business_name, rp.contact_name), 'sub', concat_ws(' · ', rp.email, rp.phone, replace(rp.status::text, '_', ' ')), 'href', '/admin/referral-partners/' || rp.id) x
          from referral_partners rp
         where lower(coalesce(rp.business_name, '')) like l or lower(coalesce(rp.contact_name, '')) like l or lower(coalesce(rp.email, '')) like l
         order by rp.created_at desc limit 8) s), '[]'::jsonb)));
  return jsonb_build_object('q', q, 'groups', g);
end $$;
select pg_temp.copy_grants('app.admin_search(uuid, text)'::regprocedure, 'app.admin_search_pre6445(uuid, text)'::regprocedure);
revoke all on function app.admin_search_pre6445(uuid, text) from public, anon, authenticated;
grant execute on function app.admin_search_pre6445(uuid, text) to service_role;
