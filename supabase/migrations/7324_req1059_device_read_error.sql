-- REQ-1059 (owner, Dec 12: "It should be at 0"). Dec 19 check (25 h, 7 deploys): 2 errors. One was a visitor's browser on
-- /cars: "NotReadableError: The I/O read operation failed.", which the browser raises when the device cannot read a file,
-- the camera or the microphone (another app holds it, or a picked file was moved). The site cannot cause or fix it, so it
-- is kind foreign and opens no "Website crash" To do. The other (fetch failed during the 4z17 deploy's Caddy reload) is
-- fixed in code (postgrest.ts directRest).
-- Starts from the live definition (7218; no later patch).

create or replace function app.client_error_kind(p_message text, p_stack text default null) returns text
language sql immutable set search_path = public, app as $$
  select case
    when m ~* '(failed to fetch|network ?error|(^|: )load failed|networkerror|network connection was lost|internet connection appears to be offline|connection closed)' then 'network'
    when m ~* '(transition was aborted|transition was skipped|navigation aborted|skiptransition\(\)|skipping view transition)' then 'transition'
    when m ~* '(failed to find server action|server action .* was not found|unrecognizedactionerror|older or newer deployment|chunkloaderror|loading (css )?chunk|failed to load chunk|dynamically imported module|importing a module script failed)' then 'stale_build'
    when m ~* '(removechild|insertbefore|the object can not be found here|notfounderror|is not a child of this node)' then 'translation'
    when m ~* '#4(18|23|25)\M' and coalesce(p_stack, '') ~ '^hints .*( font=[1-9]|goog-gt-tt|__gcrremoteframetoken)' then 'translation'
    when m ~* '(^script error\.?$|chrome-extension:|moz-extension:|safari-web-extension:|metamask|^object not found matching id:\d+, methodname:|^notreadableerror\M)' then 'foreign'
    when m ~* 'maximum call stack size exceeded' and coalesce(p_stack, '') !~ '/_next/' then 'foreign'
    else 'crash' end
  from (select coalesce(btrim(p_message), '') m) x
$$;
comment on function app.client_error_kind(text, text) is 'r47 (2895), REQ-910 (6599), REQ-1059 (7218, 7324): the kind of a browser error report: crash, or one of the noise kinds that never open a To do.';

update client_errors set kind = app.client_error_kind(message, stack) where kind = 'crash' and app.client_error_kind(message, stack) <> 'crash';
