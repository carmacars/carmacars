-- 7458 (REQ-1309, owner Dec 24): a client could not pay a chauffeur invoice by card and nobody was told.
--   1. server_invoice_pay_trouble(link, reason), called by the invoice pay page when a card payment cannot open, does not load,
--      or is refused: one urgent Finance To do for the invoice and the urgent alert invoice_pay_trouble to the Admins and
--      Finance, with the invoice (and chauffeur booking) number. Trying again within 30 minutes makes no second alert.
--   2. The To do closes by itself when the invoice is paid or void.
--   3. server_invoice_payer(link): the client's name, email and phone, sent with the payment for the card processor's checks.
insert into staff_alert_rules (rule, label, grp, who, tier, topic, wired, hint, sort, pref_type)
values ('invoice_pay_trouble', 'A client cannot pay an invoice by card', 'Money', '{admin,fn:finance}', 'urgent', 'alerts', true,
        'The card form on an invoice link (a chauffeur booking, an invoice to anyone) did not open, or the card was refused. At most once every 30 minutes an invoice.', 21, 'staff_money')
on conflict (rule) do nothing;
insert into task_rules (task_type, queue, title, priority, auto_close, auto_close_note)
values ('invoice_pay_trouble', 'finance', 'A client cannot pay an invoice by card', 'urgent', 'person', 'Closes at once when the invoice is paid or void (7458).')
on conflict (task_type) do nothing;

create function app.invoice_pay_trouble(p_token uuid, p_reason text, p_now timestamptz default now()) returns uuid
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  i partner_invoices;
  v_ref text;
  v_task uuid;
  v_bucket text := (floor(extract(epoch from p_now) / 1800))::bigint::text;
  v_reason text := left(coalesce(nullif(btrim(p_reason), ''), 'no reason given'), 300);
  v_title text;
begin
  select * into i from partner_invoices where view_token = p_token and status = 'sent' and paid_cents < total_cents;
  if i.id is null then return null; end if;
  select reference into v_ref from chauffeur_requests where invoice_id = i.id order by created_at desc limit 1;
  v_title := format('%s: the client cannot pay by card', concat_ws(' ', v_ref, i.invoice_number));
  v_task := app.raise_task(p_type => 'invoice_pay_trouble', p_title => v_title,
    p_detail => left(format('On the invoice link: %s. Check in Airwallex that nothing was charged, then contact the client and offer e-Transfer.', v_reason), 1000),
    p_related_table => 'partner_invoices', p_related_id => i.id, p_priority => 'urgent', p_queue => 'finance', p_dedupe => 'invoice_pay_trouble:' || i.id);
  perform app.staff_alert('invoice_pay_trouble', 'partner_invoice', i.id, v_bucket, v_title, left(v_reason, 160),
    jsonb_build_object('invoice_id', i.id, 'invoice_number', i.invoice_number, 'task_id', v_task, 'path_admin', '/admin/finance?tab=invoices'));
  return v_task;
end $$;
create function public.server_invoice_pay_trouble(p_token uuid, p_reason text) returns uuid
language sql security definer set search_path = public, app, pg_temp as $$ select app.invoice_pay_trouble(p_token, p_reason) $$;

create function app.tg_invoice_pay_trouble_done() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  update tasks set status = 'done', completed_at = now(), completion_note = case when new.status = 'void' then 'The invoice is void' else 'The invoice is paid' end
   where task_type = 'invoice_pay_trouble' and related_table = 'partner_invoices' and related_id = new.id and status in ('open', 'in_progress', 'waiting');
  return null;
exception when others then
  raise warning '7458: the To do of invoice % was not closed: %', new.invoice_number, sqlerrm;
  return null;
end $$;
create trigger invoice_pay_trouble_done after update of paid_cents, status on partner_invoices
  for each row when (new.status = 'void' or (new.total_cents > 0 and new.paid_cents >= new.total_cents)) execute function app.tg_invoice_pay_trouble_done();

create function public.server_invoice_payer(p_token uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_strip_nulls(jsonb_build_object('email', nullif(btrim(i.to_email), ''), 'phone_number', nullif(btrim(i.to_phone), ''),
    'first_name', nullif(split_part(btrim(coalesce(i.to_name, '')), ' ', 1), ''),
    'last_name', nullif(btrim(substr(btrim(coalesce(i.to_name, '')), length(split_part(btrim(coalesce(i.to_name, '')), ' ', 1)) + 1)), '')))
    from partner_invoices i where i.view_token = p_token and i.status = 'sent'
$$;

revoke all on function app.invoice_pay_trouble(uuid, text, timestamptz), public.server_invoice_pay_trouble(uuid, text), app.tg_invoice_pay_trouble_done(), public.server_invoice_payer(uuid) from public, anon, authenticated;
grant execute on function app.invoice_pay_trouble(uuid, text, timestamptz), public.server_invoice_pay_trouble(uuid, text), app.tg_invoice_pay_trouble_done(), public.server_invoice_payer(uuid) to service_role;
