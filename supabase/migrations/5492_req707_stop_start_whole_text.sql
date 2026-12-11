-- 5492 (REQ-707, REQ-727; owner, Dec 4: "The stop and start thing should be only if that's the only thing sent in that message"; the Admin
-- card the same day: "Only STOP and START"): a text to the CarmaCars number opts the number out only when it is the word
-- STOP alone, and back in only when it is START alone. Case, spaces, punctuation and emoji around the word do not matter
-- ("Stop." counts); any other word or a longer message is a normal message. Before, 0085 also took STOPALL, UNSUBSCRIBE,
-- CANCEL, END, QUIT, ARRET (out) and UNSTOP, YES (in), and 0096 added STOP ALL, OPT OUT, OPTOUT, REVOKE, UNSUBSCRIBE ALL,
-- STOP PLEASE, PLEASE STOP (out) and OPT IN, OPTIN, RESUME, START ALL (in): a renter who texted "Cancel" about a booking
-- was opted out. Quo and the carriers may still apply their own keywords on their side.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare
  d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then
    raise exception '5492: the text to change was not found in %: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.server_phone_event_pre0096(jsonb)'::regprocedure,
  $o$if btrim(upper(coalesce(v_body, ''))) ~ '^(STOP|STOPALL|UNSUBSCRIBE|CANCEL|END|QUIT|ARRET)$' then$o$,
  $n$if regexp_replace(upper(coalesce(v_body, '')), '[^A-Z0-9]', '', 'g') = 'STOP' then$n$);
select pg_temp.patch_fn('app.server_phone_event_pre0096(jsonb)'::regprocedure,
  $o$elsif btrim(upper(coalesce(v_body, ''))) ~ '^(START|UNSTOP|YES)$' and t.opted_out_at is not null then$o$,
  $n$elsif regexp_replace(upper(coalesce(v_body, '')), '[^A-Z0-9]', '', 'g') = 'START' and t.opted_out_at is not null then$n$);

-- 0096's extra keywords go
drop trigger if exists phone_activity_keywords on phone_activity;
drop function if exists app.sms_keywords();
