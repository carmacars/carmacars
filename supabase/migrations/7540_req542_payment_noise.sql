-- REQ-542 (Abbas, Dec 4: fix the open bug reports and the site errors). Dec 24 check of the error log: three reports that
-- are not a broken page each opened a high-priority "Website crash" To do. The card window reports what happens in it
-- since Dec 22 (web/src/lib/card-js.ts): a person who closes it, and a bank that declines the card (the processor's own
-- frame shows the reason and lets them try another card). The third is a script of another origin that was refused access
-- to a frame, with no frame of the site in its stack. All three are kept in the log as kind foreign and open no To do.
-- Every other card window failure (blocked, did not load, timed out, any other processor error) stays a crash.
-- Starts from the live definition (7324; no later patch).

create or replace function app.client_error_kind(p_message text, p_stack text default null) returns text
language sql immutable set search_path = public, app as $$
  select case
    when m ~ '^card form: (window closed by the renter$|Drop-in error event: .*"code": ?"issuer_declined")' then 'foreign'
    when m ~* '(failed to fetch|network ?error|(^|: )load failed|networkerror|network connection was lost|internet connection appears to be offline|connection closed)' then 'network'
    when m ~* '(transition was aborted|transition was skipped|navigation aborted|skiptransition\(\)|skipping view transition)' then 'transition'
    when m ~* '(failed to find server action|server action .* was not found|unrecognizedactionerror|older or newer deployment|chunkloaderror|loading (css )?chunk|failed to load chunk|dynamically imported module|importing a module script failed)' then 'stale_build'
    when m ~* '(removechild|insertbefore|the object can not be found here|notfounderror|is not a child of this node)' then 'translation'
    when m ~* '#4(18|23|25)\M' and coalesce(p_stack, '') ~ '^hints .*( font=[1-9]|goog-gt-tt|__gcrremoteframetoken)' then 'translation'
    when m ~* '(^script error\.?$|chrome-extension:|moz-extension:|safari-web-extension:|metamask|^object not found matching id:\d+, methodname:|^notreadableerror\M)' then 'foreign'
    when m ~* '(maximum call stack size exceeded|^(securityerror: )?blocked a frame with origin .* from accessing a cross-origin frame)' and coalesce(p_stack, '') !~ '/_next/' then 'foreign'
    else 'crash' end
  from (select coalesce(btrim(p_message), '') m) x
$$;
comment on function app.client_error_kind(text, text) is 'r47 (2895), REQ-910 (6599), REQ-1059 (7218, 7324), REQ-542 (7540): the kind of a browser error report: crash, or one of the noise kinds that never open a To do.';

update client_errors set kind = app.client_error_kind(message, stack) where kind = 'crash' and app.client_error_kind(message, stack) <> 'crash';
