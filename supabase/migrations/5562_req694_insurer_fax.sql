-- 5562 (REQ-694): an insurer estimate or invoice can be sent by fax as well as email, logged like an email send.
-- The fax provider (Telnyx, behind FAX_PROVIDER and its keys) is called by the site; the database keeps each send (who, to
-- which number, which version, the provider's id and answer) and writes it to the rental's history. Nothing here sends.
set local check_function_bodies = off;

create table if not exists insurer_faxes (
  id           uuid primary key default gen_random_uuid(),
  booking_id   uuid not null references bookings (id) on delete cascade,
  invoice_id   uuid not null references insurer_invoices (id) on delete cascade,
  version      integer not null check (version >= 1),
  to_number    text not null check (to_number ~ '^\+[1-9][0-9]{7,14}$'),
  provider     text not null,
  provider_id  text,
  status       text not null default 'queued' check (status in ('queued', 'sent', 'delivered', 'failed')),
  error        text check (char_length(error) <= 500),
  created_by   uuid references users (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists insurer_faxes_booking on insurer_faxes (booking_id, created_at desc);
alter table insurer_faxes enable row level security;
revoke all on insurer_faxes from anon, authenticated;
comment on table insurer_faxes is 'Each fax of an insurer estimate or invoice version (5562, REQ-694): the number, the version, the provider and its answer.';

-- what the site needs before it sends: the version exists, Finance or an Admin asks, the last number used for this insurer
create function public.server_insurer_fax_prepare(p_by uuid, p_booking text, p_version integer default null) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  ii insurer_invoices;
  v insurer_invoice_versions;
begin
  perform app.insurer_assert(p_by, true);
  b := app.insurer_booking(p_booking);
  ii := app.insurer_live_invoice(b.id);
  if ii.id is null then raise exception 'There is no invoice yet: send one first' using errcode = 'P0002'; end if;
  select * into v from insurer_invoice_versions where invoice_id = ii.id and (p_version is null or version = p_version) order by version desc limit 1;
  if v.id is null then raise exception 'Send the invoice or estimate once first: a fax sends a version that was sent' using errcode = 'P0002'; end if;
  return jsonb_build_object('booking_id', b.id, 'invoice_id', ii.id, 'version', v.version, 'kind', v.kind, 'invoice_number', ii.invoice_number,
    'last_to', (select f.to_number from insurer_faxes f join bookings x on x.id = f.booking_id where x.insurer_id = b.insurer_id order by f.created_at desc limit 1));
end $$;

create function public.server_insurer_fax_record(p_by uuid, p_booking uuid, p_invoice uuid, p_version integer, p_to text, p_provider text,
                                                 p_provider_id text, p_status text, p_error text default null) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_id uuid;
  v_status text := case when p_status in ('queued', 'sent', 'delivered', 'failed') then p_status else 'queued' end;
begin
  perform app.insurer_assert(p_by, true);
  insert into insurer_faxes (booking_id, invoice_id, version, to_number, provider, provider_id, status, error, created_by)
  values (p_booking, p_invoice, p_version, p_to, p_provider, nullif(p_provider_id, ''), v_status, left(nullif(p_error, ''), 500), p_by) returning id into v_id;
  perform app.insurer_log(p_by, p_booking, case when v_status = 'failed' then format('Fax of version %s to %s failed: %s', p_version, p_to, coalesce(left(p_error, 200), 'no answer'))
                                               else format('Version %s faxed to %s (%s)', p_version, p_to, v_status) end, jsonb_build_object('version', p_version, 'channel', 'fax'));
  return jsonb_build_object('id', v_id, 'status', v_status);
end $$;

revoke all on function public.server_insurer_fax_prepare(uuid, text, integer) from public, anon, authenticated;
revoke all on function public.server_insurer_fax_record(uuid, uuid, uuid, integer, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.server_insurer_fax_prepare(uuid, text, integer) to service_role;
grant execute on function public.server_insurer_fax_record(uuid, uuid, uuid, integer, text, text, text, text, text) to service_role;
