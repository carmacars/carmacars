-- 7913 (REQ-1509, Dec 31 2026): "every single email is landing in the salespeople's inbox ... It should be just the emails that
-- are owners or renters." Before: every email to a lead inbox from a stranger was a sales lead unless a list of pitches caught
-- it. After: a stranger's email is a lead only when it asks to rent or offers a car. Everything else stays on Unmatched for a
-- person (customer service; Admin sees all). Writing to owners@ is itself an owner asking, and one about a deposit, refund or legal step is its own high To do.
set local check_function_bodies = off;

create function app.email_wants_us(p_subject text, p_body text) returns boolean
    language sql immutable set search_path to 'public', 'app', 'pg_temp' as $_$
  with t as (select regexp_replace(regexp_replace(concat_ws(E'\n\n', p_subject, replace(left(p_body, 3000), E'\r', '')), '(https?://|www\.)\S+|\S+@\S+', ' ', 'gi'),
                                  '([^\n])\n([^\n])', '\1 \2', 'g') as x),
  n as (select '(car|cars|vehicle|vehicles|suv|suvs|sedan|truck|van|vans|minivan|tesla|cybertruck|bmw|mercedes|audi|porsche|cadillac|escalade|corvette|yukon|tahoe|navigator|civic|corolla|elantra|tucson|rav4|4runner|jeep|lexus|lamborghini|voiture|range rover|mustang|ford|chevrolet|chevy|honda|toyota|nissan|hyundai|kia|dodge|gmc|lincoln|volkswagen|mazda|subaru|acura|infiniti|volvo|genesis|macan|cayenne|camry|accord|sentra|altima|sonata|malibu|wrangler|bronco|explorer|model [3sxy])' as noun)
  select t.x ~* ('\m(rent|renting|hire|lease|leasing|book|booking|reserve|louer)\M[^.?!\n]{0,60}\m' || n.noun || '\M')
      or t.x ~* ('\m' || n.noun || '\M[^.?!\n]{0,60}\m(rental|rentals|for rent|to rent|available|availability)\M')
      or t.x ~* ('\m(rental|rent)\M[^.?!\n]{0,40}\m(inquiry|enquiry|quote|request|rates?|prices?|options?)\M')
      or t.x ~* '\m(i|we)\M[^.?!\n]{0,50}\m(rent|renting|rental|reserve|lease)\M'
      or t.x ~* ('\m(need|want|looking for|looking to (rent|lease|book)|get)\M[^.?!\n]{0,30}\m' || n.noun || '\M')
      or (t.x ~* ('\m(my|our)\M[^.?!\n]{0,30}\m' || n.noun || '\M') and t.x ~* '\m(list|rent|rental|earn|manage|managed|owner|program|programme|partner|consign|host)')
      or t.x ~* '\mowner (rental )?(program|programme)\M'
      or t.x ~* ('\m(do you have|is the|are the|i have|i own)\M[^.!\n]{0,40}\m' || n.noun || '\M')
      or t.x ~* ('\m(any|which)\M[^.?!\n]{0,30}\m' || n.noun || '\M[^.!\n]{0,60}\?')   -- "Any SUV this weekend?"
      or t.x ~* ('\m' || n.noun || '\M[^.?!\n]{0,30}\m(for|this|next) (the |a )?(weekend|week|month|day|days|trip|wedding)\M')   -- "SUV for the weekend"
    from t, n
$_$;
revoke all on function app.email_wants_us(text, text) from public;
grant execute on function app.email_wants_us(text, text) to service_role;

-- money, deposits and legal steps are read by a person the same day
create function app.email_is_urgent(p_subject text, p_body text) returns boolean
    language sql immutable set search_path to 'public', 'app', 'pg_temp' as $_$
  select concat_ws(' ', p_subject, left(p_body, 3000)) ~* '\m(deposit (back|return|refund)|(return|refund) (of )?(my |the )?deposit|my deposit|waiting for (the |my )?deposit|refund|final demand|small claims|charge ?back|lawyer|paralegal|legal action|consumer protection|complaint)\M'
$_$;
revoke all on function app.email_is_urgent(text, text) from public;
grant execute on function app.email_is_urgent(text, text) to service_role;

create function app.email_to_a_person(p_id uuid, p_why text default null) returns void
    language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare e inbound_emails;
begin
  select * into e from inbound_emails where id = p_id;
  if e.id is null or exists (select 1 from tasks where dedupe_key = 'email_person:' || e.id) then return; end if;
  if p_why is null and not app.email_is_urgent(e.subject, e.body) then return; end if;
  perform app.raise_task(p_type => 'email_unmatched', p_queue => 'cs', p_priority => 'high',
    p_title => left('Read and answer ' || coalesce(e.from_name, e.from_address) || ' <' || e.from_address || '>: ' || coalesce(nullif(btrim(e.subject), ''), 'no subject'), 200),
    p_detail => left(coalesce(p_why || ' ', '') || format('From %s. Open it in Renters > Unmatched or Messages and answer today.', coalesce(e.from_name, e.from_address)), 1000),
    p_booking => e.booking_id, p_renter => e.renter_id,
    p_related_table => 'inbound_emails', p_related_id => e.id, p_dedupe => 'email_person:' || e.id);
end $$;
revoke all on function app.email_to_a_person(uuid, text) from public;
grant execute on function app.email_to_a_person(uuid, text) to service_role;

-- an email wrongly filed as automatic goes back to its person's conversation, or to Unmatched
create function app.email_unhide(p_id uuid) returns void
    language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $_$
declare e inbound_emails; v_r uuid; v_o uuid; v_b uuid;
begin
  select * into e from inbound_emails where id = p_id;
  if e.id is null then return; end if;
  v_r := app.comms_renter(e.from_address, null);
  if v_r is null then
    select o.id into v_o from owners o left join users u on u.id = o.user_id where lower(o.email) = lower(e.from_address) or lower(u.email) = lower(e.from_address) order by o.created_at limit 1;
  end if;
  select b.id into v_b from bookings b where b.booking_number = upper(substring(concat_ws(' ', e.subject, e.body) from '\m(?:CC|cc)-[0-9]{4,6}\M')) and (v_r is null or b.renter_id = v_r);
  update inbound_emails set automated = false, renter_id = coalesce(renter_id, v_r), owner_id = coalesce(owner_id, v_o), booking_id = coalesce(booking_id, v_b),
         match_how = coalesce(match_how, case when v_b is not null then 'booking_number' when v_r is not null then 'renter_email' when v_o is not null then 'owner_email' end),
         filed_as = null
   where id = e.id;
  perform app.inbound_email_file(e.id);
end $_$;
revoke all on function app.email_unhide(uuid) from public;
grant execute on function app.email_unhide(uuid) to service_role;

-- the monitor: a person's own email that was filed as automatic (the Dec 30 deposit demand) gets a To do
create function app.email_hidden_people() returns integer
    language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $_$
declare r record; n integer := 0;
begin
  for r in
    select e.id from inbound_emails e
     where e.received_at > now() - interval '14 days' and e.automated
       and not app.sender_is_automated(lower(e.from_address), null) and (app.email_sender_known(e.from_address)).id is null
       and lower(e.from_address) !~ '@([a-z0-9-]+\.)*(carmacars\.ca|airwallex\.com|google\.com|interac\.ca)$'
       and (app.comms_renter(e.from_address, null) is not null
            or exists (select 1 from owners o where lower(o.email) = lower(e.from_address))
            or (lower(split_part(e.from_address, '@', 2)) ~ '^(gmail|hotmail|outlook|yahoo|icloud|live|me)\.(com|ca)$' and (concat_ws(' ', e.subject, e.body) ~* '\mCC-[0-9]{4,6}\M' or app.email_is_urgent(e.subject, e.body))))
       and not exists (select 1 from tasks t where t.dedupe_key = 'email_person:' || e.id)
     limit 20
  loop
    perform app.email_unhide(r.id);
    perform app.email_to_a_person(r.id, 'This looks like a customer, but it was filed as an automatic email.');
    n := n + 1;
  end loop;
  return n;
end $_$;
revoke all on function app.email_hidden_people() from public;
grant execute on function app.email_hidden_people() to service_role;

create or replace function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if (length(v) - length(replace(v, p_old, ''))) / length(p_old) <> 1 then raise exception '7913: % does not hold the text once: %', p_fn, left(p_old, 80); end if;
  execute replace(v, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.email_lead_capture(jsonb)'::regprocedure, $o$  if e.filed_as = 'booking' then$o$, $n$  perform app.email_to_a_person(e.id);   -- REQ-1509: a deposit, refund or legal email is its own To do, whoever sent it
  if e.filed_as = 'booking' then$n$);

select pg_temp.patch_fn('app.email_lead_capture(jsonb)'::regprocedure, $o$  r := app.email_lead_capture_pre7678(p);$o$, $n$  -- REQ-1509: a stranger's email is a lead only when it asks to rent or offers a car; else a person sorts it (Unmatched)
  if v_r is null and v_kind = 'contact' and e.lead_id is null and not app.email_wants_us(p ->> 'subject', p ->> 'body')
     and not exists (select 1 from lead_contacts c join leads x on x.id = c.lead_id where lower(btrim(x.email)) = v_from) then
    perform app.email_unmatched_sync();
    return jsonb_build_object('ok', true, 'skipped', 'a person sorts it', 'quiet', true);
  end if;
  r := app.email_lead_capture_pre7678(p);$n$);

select pg_temp.patch_fn('app.email_unmatched_sync()'::regprocedure, $o$begin
  if n > 0 then$o$, $n$begin
  perform app.email_hidden_people();
  if n > 0 then$n$);

-- Messages: filter by who it is
select pg_temp.patch_fn('public.server_msg(uuid,text,jsonb)'::regprocedure, $o$            or (p ->> 'filter' = 'staff' and r.kind = 'g')$o$, $n$            or (p ->> 'filter' = 'staff' and r.kind = 'g')
            or (p ->> 'filter' = 'renters' and r.kind = 'r')
            or (p ->> 'filter' = 'owners' and r.kind = 'o')
            or (p ->> 'filter' = 'leads' and r.kind = 'l')$n$);
