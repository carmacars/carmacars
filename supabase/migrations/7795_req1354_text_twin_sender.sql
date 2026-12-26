-- 7795 (REQ-1354, Dec 26 2026): an Interac text is taken for the text of a settled e-Transfer when the amount is the same and
-- both came within the hour. The sender was not read: a text of another renter's e-Transfer of the same amount was set aside
-- as a copy, with no To do. Two names with no word in common are two people. A missing name is read as before.
create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare
  d text := pg_get_functiondef(p_fn);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then raise exception '7795: "%" is not once in %', p_old, p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;

create function app.etransfer_other_sender(a text, b text) returns boolean
language sql immutable set search_path = public, app, pg_temp as $$
  select cardinality(app.name_words(a)) > 0 and cardinality(app.name_words(b)) > 0 and not (app.name_words(a) && app.name_words(b))
$$;
revoke all on function app.etransfer_other_sender(text, text) from public, anon, authenticated;
grant execute on function app.etransfer_other_sender(text, text) to service_role;

-- the text after its email: is there one, and which one
select pg_temp.patch_fn('app.etransfer_pair(uuid, boolean)', $a$e.amount_cents = r.amount_cents and e.status = 'recorded'
       and abs($a$, $b$e.amount_cents = r.amount_cents and e.status = 'recorded' and not app.etransfer_other_sender(e.sender_name, r.sender_name)
       and abs($b$);
select pg_temp.patch_fn('app.etransfer_pair(uuid, boolean)', $a$e.amount_cents = r.amount_cents and e.status = 'recorded'
          and not exists$a$, $b$e.amount_cents = r.amount_cents and e.status = 'recorded' and not app.etransfer_other_sender(e.sender_name, r.sender_name)
          and not exists$b$);
-- the text before its email
select pg_temp.patch_fn('app.etransfer_settle(uuid, uuid, uuid[], text, uuid)', $a$r.source = 'bank_email' and e.amount_cents = r.amount_cents
$a$, $b$r.source = 'bank_email' and e.amount_cents = r.amount_cents and not app.etransfer_other_sender(e.sender_name, r.sender_name)
$b$);
