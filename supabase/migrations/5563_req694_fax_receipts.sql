-- 5563 (REQ-694): the fax provider's delivery receipt. Telnyx tells the site when a fax was delivered or failed; the site
-- passes the provider's fax id and the answer here. The send's status follows, and a failure or a delivery is written to the
-- rental's history. Nothing else changes.
create function public.server_insurer_fax_update(p_provider_id text, p_status text, p_error text default null) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  f insurer_faxes;
  v_status text := case when p_status in ('queued', 'sent', 'delivered', 'failed') then p_status end;
begin
  if v_status is null or nullif(p_provider_id, '') is null then return jsonb_build_object('updated', false); end if;
  select * into f from insurer_faxes where provider_id = p_provider_id order by created_at desc limit 1 for update;
  if f.id is null then return jsonb_build_object('updated', false); end if;
  -- a receipt never moves a fax backwards (delivered and failed are final)
  if f.status in ('delivered', 'failed') or (f.status = 'sent' and v_status = 'queued') then return jsonb_build_object('updated', false, 'status', f.status); end if;
  update insurer_faxes set status = v_status, error = left(nullif(p_error, ''), 500), updated_at = now() where id = f.id;
  if v_status in ('delivered', 'failed') then
    perform app.insurer_log(null, f.booking_id, case when v_status = 'delivered' then format('Fax of version %s delivered to %s', f.version, f.to_number)
      else format('Fax of version %s to %s failed: %s', f.version, f.to_number, coalesce(left(p_error, 200), 'no answer')) end, jsonb_build_object('version', f.version, 'channel', 'fax'));
  end if;
  return jsonb_build_object('updated', true, 'status', v_status);
end $$;
revoke all on function public.server_insurer_fax_update(text, text, text) from public, anon, authenticated;
grant execute on function public.server_insurer_fax_update(text, text, text) to service_role;
