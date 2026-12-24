-- 7415 (REQ-1287, Abbas Dec 23 2026 19:29 UTC: "The entire request setup should save progress").
-- A signing was picked up again for 2 hours only, then the renter started over; the name and the drawn signature never
-- came back after a refresh. Now a renter's own remote signing (rental agreement, amendment, new version) stays for as
-- long as what it signs is open with the same text (an offer that expires voids its agreement, so it ends there), and
-- the page gets the name and the drawings back. Every other signing keeps the 2 hours. Older than 2 hours, a session
-- signs nothing whose text changed. A one-time code, when Program settings require one, is asked again after a day.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare
  d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then
    raise exception '7415: the text to change was not found in %: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;

-- Does everything this session showed the signer still stand, word for word, and still wait for their signature?
create function app.esign_documents_current(s public.esign_sessions) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  with now_docs as (
    select lower(d ->> 'sha256') as sha
      from jsonb_array_elements(case when s.context = 'rental_agreement' then public.server_esign_signer(null, null, s.signer_ref) -> 'documents' end) d
    union all
    select m.document_sha256 from booking_amendments m where s.context = 'amendment' and m.id = s.signer_ref and m.status = 'open'
    union all
    select x.sha from agreement_version_signers g join agreement_versions v on v.id = g.version_id
      cross join lateral (values (v.carmacars_sha256), (v.blindspot_sha256)) x(sha)
     where s.context = 'agreement_version' and g.id = s.signer_ref and g.status = 'waiting' and v.status = 'awaiting_signature'
  )
  select jsonb_array_length(s.documents) > 0
     and not exists (select 1 from jsonb_array_elements(s.documents) d where not exists (select 1 from now_docs n where n.sha = lower(d ->> 'sha256')))
$$;

create function app.esign_session_live(s public.esign_sessions) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select s.created_at > now() - interval '2 hours'
      or (s.method = 'remote' and s.context in ('rental_agreement', 'amendment', 'agreement_version') and app.esign_documents_current(s))
$$;

select pg_temp.patch_fn('app.esign_is_ready(public.esign_sessions)',
  $o$s.created_at > now() - interval '2 hours'$o$, $n$app.esign_session_live(s)$n$);

-- the renter's own remote session is picked up again however old (the same documents, word for word); a signature
-- collected on a staff device keeps the 2 hours
select pg_temp.patch_fn('app.server_esign_start_pre0193(jsonb)',
  $o$     and created_at > now() - interval '2 hours' and documents = coalesce(p -> 'documents', '[]'::jsonb)
   order by created_at desc limit 1;$o$,
  $n$     and (created_at > now() - interval '2 hours' or method = 'remote') and documents = coalesce(p -> 'documents', '[]'::jsonb)
   order by created_at desc limit 1;
  if s.id is not null and s.method = 'remote' then
    -- coming back later: the code limit counts an hour, and a required code is asked again after a day
    update esign_sessions set otp_sends = 0 where id = s.id and otp_sends > 0 and otp_sent_at < now() - interval '1 hour';
    update esign_sessions set otp_verified_at = null, updated_at = now()
     where id = s.id and otp_verified_at < now() - interval '24 hours' and coalesce((app.settings()).esign_code_required, false);
  end if;$n$);

-- What the signing page gets back after a refresh or a later visit: the renter's own remote signing only (the server
-- checks who is asking before it calls this), and only once a required code is confirmed.
create function public.server_esign_kept(p_session uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object('full_name', s.full_name,
           'signature_path', case when s.signature_method = 'drawn' then s.signature_path end,
           'initials_path', (select x.value ->> 'path' from jsonb_each(s.initials) x where x.value ->> 'path' is not null order by x.key limit 1))
    from esign_sessions s
   where s.id = p_session and s.signed_at is null and s.method = 'remote' and s.context in ('rental_agreement', 'amendment', 'agreement_version')
     and app.esign_session_live(s)
     and (s.otp_verified_at is not null or not coalesce((app.settings()).esign_code_required, false))
$$;
revoke all on function app.esign_documents_current(public.esign_sessions), app.esign_session_live(public.esign_sessions) from public, anon, authenticated;
grant execute on function app.esign_documents_current(public.esign_sessions), app.esign_session_live(public.esign_sessions) to service_role;
revoke all on function public.server_esign_kept(uuid) from public, anon, authenticated;
grant execute on function public.server_esign_kept(uuid) to service_role;
