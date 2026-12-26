-- 7845 (REQ-1438): an owner who has signed Form A (or B) signs it again when another car joins (5613), and that signature
-- was refused: the new form went in beside the approved one, and an owner has one of each. The page said "Something went
-- wrong" and the car could not go further. The form signed last takes the place of the one before, which stays on file.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then
    raise exception '7845: the text to change is not in % exactly once: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.sign_request_sign_0044(uuid,uuid,jsonb)'::regprocedure,
  $o$form_code = upper(right(r.doc_type, 1)) and status = 'uploaded';$o$,
  $n$form_code = upper(right(r.doc_type, 1)) and status in ('uploaded', 'approved');$n$);
