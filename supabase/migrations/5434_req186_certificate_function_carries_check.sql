-- 5434 (R50 hotfix 2; REQ-186): the certificate of completion of a signed rental agreement prints the full name typed, the
-- place and the ID check. 5420 added those three fields to app.esign_cert_json, but the signed copy reads its signers from
-- public.server_esign_certificate (0154), which builds its own list and never called that function: the audit page showed
-- "Signature against the ID on file: not checked" and no name or place for a drawn signature that was checked. CI run
-- 46279851090, tests/e2e/signed-pdf-signature.spec.ts, reproduced locally.
-- From the live definition: the same four fields, in the same keys, after signed_at. Re-run safe.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare
  d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then
    raise exception '5434: the text to change was not found in %: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('public.server_esign_certificate(text, uuid[])',
$o$           'typed_fallback', s.typed_fallback, 'signed_at', s.signed_at,$o$,
$n$           'typed_fallback', s.typed_fallback, 'signed_at', s.signed_at,
           'full_name', s.full_name, 'ip_place', s.ip_place, 'id_match', s.id_match, 'id_match_reason', s.id_match_reason,$n$);
