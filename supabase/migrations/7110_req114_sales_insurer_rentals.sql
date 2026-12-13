-- 7110 (REQ-114): sales staff enter insurance replacements.
-- The owner's rule (REQ-114): "the sales portal must let sales staff enter rentals and offers". Sales already add a rental
-- and send an offer (0129); Insurance replacements (5120) were for an Admin, Finance and customer service only, so a
-- salesperson could not enter a rental an insurer pays for. Sales now work Insurance replacements too (add, change,
-- extend, the drafts). Money stays as it was: sending an invoice and recording what an insurer approves or pays still
-- needs Finance or an Admin (app.insurer_assert p_money, app.user_runs_finance). Field staff stay out.
-- No applied migration is edited: the helper is replaced with the same signature.

create or replace function app.insurer_rentals_may(p_user uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(app.user_is_admin(p_user), false) or coalesce(app.user_va_has(p_user, 'finance'), false)
      or coalesce(app.user_va_has(p_user, 'cs'), false) or coalesce(app.user_va_has(p_user, 'sales'), false)
$$;
comment on function app.insurer_rentals_may(uuid) is 'Who works Insurance replacements (5120, 7110): an Admin, Finance, customer service or sales. Money needs app.user_runs_finance.';

create or replace function app.insurer_assert(p_user uuid, p_money boolean default false) returns void
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if not app.insurer_rentals_may(p_user) then raise exception 'Insurance replacements are for Admins, Finance and customer service, and sales' using errcode = '42501'; end if;
  if p_money and not app.user_runs_finance(p_user) then raise exception 'Finance or an Admin sends invoices and records what an insurer approves and pays' using errcode = '42501'; end if;
end $$;

revoke all on function app.insurer_rentals_may(uuid) from public, anon, authenticated;
revoke all on function app.insurer_assert(uuid, boolean) from public, anon, authenticated;
grant execute on function app.insurer_rentals_may(uuid) to service_role;
grant execute on function app.insurer_assert(uuid, boolean) to service_role;
