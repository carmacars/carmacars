-- 7991 (REQ-1549, Jan 1 2027): a Hold on an insurance rental. 7979 stops a send when the insurer's paperwork names another car than the one
-- driven. It cannot see a car that was named only in an older email, so two held invoices could still be sent: only a note said not to.
-- A hold is one reason on the rental. While it is on, no invoice, estimate, fax or adjuster email goes, by email or another way.
-- An Admin lifts it. Nobody is alerted. A payment that comes in for an invoice never sent is still recorded (7979).
set local check_function_bodies = off;
create or replace function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if (length(v) - length(replace(v, p_old, ''))) / length(p_old) <> 1 then raise exception '7991: % does not hold the text once: %', p_fn, left(p_old, 80); end if;
  execute replace(v, p_old, p_new);
end $$;

-- its own table, not a column of bookings: a renter and an owner can read their booking's row
create table insurer_holds (
  booking_id uuid primary key references bookings (id) on delete cascade,
  reason text not null check (char_length(reason) between 5 and 300),
  created_by uuid references users (id) on delete set null,
  created_at timestamptz not null default now()
);
comment on table insurer_holds is 'Nothing goes to the insurer of this rental while the row is here; an Admin lifts it (7991, REQ-1549)';
create index insurer_holds_created_by_idx on insurer_holds (created_by);
alter table insurer_holds enable row level security;
create policy admin_all on insurer_holds for select to authenticated using (app.is_admin());
revoke all on insurer_holds from public, anon, authenticated;
grant select on insurer_holds to authenticated;
grant all on insurer_holds to service_role;
create trigger audit_insurer_holds after insert or update or delete on insurer_holds for each row execute function app.audit_row();

create function app.insurer_hold_assert(p_booking uuid) returns void
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare h insurer_holds;
begin
  select * into h from insurer_holds where booking_id = p_booking;
  if h.booking_id is not null then
    raise exception 'On hold: nothing goes to the insurer. %. An Admin lifts the hold on the rental.', rtrim(h.reason, '. ') using errcode = '23514';
  end if;
end $$;

-- every send of an invoice, an estimate or a fax asks the first one, every adjuster email the second (7979)
select pg_temp.patch_fn('app.insurer_car_assert(uuid)'::regprocedure, $o$begin
  if (c ->> 'open')::boolean then$o$, $n$begin
  perform app.insurer_hold_assert(p_booking);   -- 7991
  if (c ->> 'open')::boolean then$n$);
select pg_temp.patch_fn('app.insurer_email_car_assert(uuid,text)'::regprocedure, $o$begin
  if not coalesce((c ->> 'open')::boolean, false) then return; end if;$o$, $n$begin
  perform app.insurer_hold_assert(p_booking);   -- 7991
  if not coalesce((c ->> 'open')::boolean, false) then return; end if;$n$);

-- the older "Mark sent (no email)" button
select pg_temp.patch_fn('app.admin_do_0030(uuid,text,jsonb)'::regprocedure, $o$  when 'insurer_invoice_send' then$o$, $n$  when 'insurer_invoice_send' then
    perform app.insurer_car_assert((select i.booking_id from insurer_invoices i where i.id = (p_ ->> 'id')::uuid));   -- 7991$n$);

-- hold: the reason puts it on (or changes the reason), empty lifts it. A person lifts it on the page: app.via is set while a connector
-- key or the site's assistant acts for somebody
select pg_temp.patch_fn('app.insurer_rental_update(uuid,jsonb)'::regprocedure, $o$ - 'car_told' - 'car_told_how' - 'car_told_on';$o$, $n$ - 'car_told' - 'car_told_how' - 'car_told_on' - 'hold';$n$);
select pg_temp.patch_fn('app.insurer_rental_update(uuid,jsonb)'::regprocedure, $o$  if nullif(btrim(q ->> 'car_told'), '') is not null then   -- 7979$o$, $n$  if q ? 'hold' then   -- 7991
    if btrim(coalesce(q ->> 'hold', '')) <> '' then
      if char_length(btrim(q ->> 'hold')) not between 5 and 300 then raise exception 'hold: say why in 5 to 300 characters' using errcode = '22023'; end if;
      insert into insurer_holds (booking_id, reason, created_by) values (b.id, btrim(q ->> 'hold'), p_by)
        on conflict (booking_id) do update set reason = excluded.reason, created_by = excluded.created_by, created_at = now();
      perform app.insurer_log(p_by, b.id, 'On hold, nothing goes to the insurer: ' || btrim(q ->> 'hold'));
      v := jsonb_set(v, '{changed}', coalesce(v -> 'changed', '[]'::jsonb) || '["on hold"]'::jsonb);
    elsif exists (select 1 from insurer_holds h where h.booking_id = b.id) then
      if not app.user_is_admin(p_by) or exists (select 1 from agent_roles r where r.user_id = p_by)
         or coalesce(current_setting('app.via', true), '') <> '' then raise exception 'An Admin lifts a hold, on the rental''s page' using errcode = '42501'; end if;
      delete from insurer_holds where booking_id = b.id;
      perform app.insurer_log(p_by, b.id, 'Hold lifted');
      v := jsonb_set(v, '{changed}', coalesce(v -> 'changed', '[]'::jsonb) || '["hold lifted"]'::jsonb);
    end if;
  end if;
  if nullif(btrim(q ->> 'car_told'), '') is not null then   -- 7979$n$);
select pg_temp.patch_fn('app.insurer_rental_json(uuid,jsonb)'::regprocedure, $o$  x := x || jsonb_build_object('car_check',$o$, $n$  x := x || jsonb_build_object('hold', (select jsonb_build_object('reason', h.reason, 'at', h.created_at, 'by', (select u.full_name from users u where u.id = h.created_by))
    from insurer_holds h where h.booking_id = (x #>> '{booking,id}')::uuid));   -- 7991
  x := x || jsonb_build_object('car_check',$n$);

revoke all on function app.insurer_hold_assert(uuid) from public, anon, authenticated;
grant execute on function app.insurer_hold_assert(uuid) to service_role;
