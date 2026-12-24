-- 7438 (REQ-1291): the temporary licence paper of Ontario. Its title says "Class M 1 Licence" and its class box says "G***", so
-- the reader answered M1 and 7428 refused a G driver at the car.
--   1. Only a G1 is refused by its class. A motorcycle class alone counts as not read: a person looks, nobody is asked.
--   2. A paper has no photo to compare the face with: a licence valid for under 100 days is a paper, and a person looks at the
--      photo card with it. Staff at the car can approve it.
-- The reader's prompt says where the class of the paper is (features/licence/aamva.ts). SCHEMA_MARKER 7438.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7438: the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.licence_issue(uuid,uuid)'::regprocedure, $o$v_class ~ '(G1|^M[12]?$)'$o$, $n$v_class ~ 'G1'$n$);
select pg_temp.patch_fn('app.licence_issue(uuid,uuid)'::regprocedure,
  $o$  v_name := ' ' || lower($o$,
  $n$  if v_on and not v_let_go and fr.expires_on - fr.issued_on < 100 then   -- 7438
    return '{"code": "paper", "why": "This is a temporary licence paper, valid only with the photo card: look at both"}';
  end if;
  v_name := ' ' || lower($n$);
