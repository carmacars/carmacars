#!/usr/bin/env bash
# REQ-1359: runs on the server (vps-ops sign-in-lock). Customer logins let in from an address after a burst of refusals (20 or
# more in an hour): signed out everywhere, the password replaced by one nobody knows, the "set a new password" email sent,
# and one private Admin To do that names them. MODE=check reads and changes nothing; MODE=lock does it.
# Prints yes, no or unknown only: never a name, an address, an id or a count (public logs). A staff, Admin or test login, or
# more than two logins, is never touched. When the sign-in's address is not the one on the customer record, no email goes out.
set -uo pipefail
MODE=${MODE:-check}
T=$(mktemp -d) || exit 1; export T; trap 'rm -rf "$T"' EXIT; chmod 700 "$T"
docker logs --timestamps supabase-auth > "$T/auth" 2>&1 || { echo "the log can be read: no"; exit 1; }
python3 - 2>/dev/null <<'PY' || { echo "the log can be read: no"; exit 1; }
import collections, ipaddress, json, os, re, subprocess
T = os.environ['T']; hour = collections.Counter(); refused = collections.defaultdict(list); logins = []
mine = set(subprocess.run(['hostname', '-I'], capture_output=True, text=True).stdout.split())
def outside(ip):
    try: return not ipaddress.ip_address(ip).is_private and ip not in mine
    except ValueError: return False
for line in open(T + '/auth', errors='ignore'):
    if not re.match(r'\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d', line): continue
    try: j = json.loads(line[line.index('{'):])
    except Exception: continue
    ip = str(j.get('remote_addr') or ''); at = line[:19] + 'Z'
    if not outside(ip): continue
    e = j.get('auth_event')
    if isinstance(e, dict) and e.get('action') == 'login' and re.fullmatch(r'[0-9a-f-]{36}', str(e.get('actor_id'))): logins.append((ip, at, e['actor_id']))
    path = str(j.get('path', '')).strip('/').split('/')[0]
    if j.get('method') == 'POST' and re.fullmatch(r'4\d\d', str(j.get('status', ''))) and (path in ('verify', 'otp', 'signup', 'factors') or (path == 'token' and j.get('grant_type') == 'password')):
        hour[(ip, line[:13])] += 1; refused[ip].append(at)
bad = {ip for (ip, _), n in hour.items() if n >= 20}
rows = [{'ip': ip, 'user_id': u, 'at': at, 'before': sum(r <= at for r in refused[ip]), 'all': len(refused[ip]), 'first': min(refused[ip]), 'last': max(refused[ip])} for ip, at, u in logins if ip in bad]
json.dump({'ips': sorted(bad), 'logins': rows}, open(T + '/found.json', 'w'))
PY
# the findings go in as one psql value, never as text in a statement
db() { docker exec -i supabase-db psql -U supabase_admin -d postgres -XAtq -v ON_ERROR_STOP=1 -v found="$(cat "$T/found.json")" 2>/dev/null; }
say() { case "$2" in t) echo "$1: yes" ;; f) echo "$1: no" ;; *) echo "$1: unknown" ;; esac; }
cat > "$T/who.sql" <<'SQL'
create temp table f as select :'found'::jsonb as j;
create temp table who as
  select x.user_id, u.email, coalesce(u.full_name, '') as full_name, a.email as auth_email, u.id is not null as on_record,
         coalesce(lower(u.email) = lower(a.email), false) as same_email, to_char(a.created_at at time zone 'America/Toronto', 'Mon FMDD YYYY') as made,
         coalesce(app.staff_is_test(x.user_id), false) or coalesce(u.is_test, false) or coalesce(app.email_is_test(a.email), false)
         or lower(split_part(a.email, '@', 2)) in ('carmacars.ca', 'example.com', 'example.org') as test,
         exists (select 1 from public.user_roles r where r.user_id = x.user_id and r.role not in ('renter', 'owner')) as staff,
         exists (select 1 from jsonb_array_elements((select j from f)->'logins') l where (l->>'user_id')::uuid = x.user_id and (l->>'before')::int >= 20) as after_burst,
         (select string_agg(distinct format('signed in %s after %s refusals (refusals %s to %s, %s in all)', to_char((l->>'at')::timestamptz at time zone 'America/Toronto', 'Mon FMDD HH24:MI'), l->>'before',
                   to_char((l->>'first')::timestamptz at time zone 'America/Toronto', 'Mon FMDD HH24:MI'), to_char((l->>'last')::timestamptz at time zone 'America/Toronto', 'Mon FMDD HH24:MI'), l->>'all'), '; ')
            from jsonb_array_elements((select j from f)->'logins') l where (l->>'user_id')::uuid = x.user_id) as story,
         (select count(*) from auth.sessions s where s.user_id = x.user_id) as sessions,
         (select count(*) from auth.sessions s where s.user_id = x.user_id and host(s.ip) in (select jsonb_array_elements_text((select j from f)->'ips'))) as sessions_there
    from (select (l->>'user_id')::uuid as user_id from jsonb_array_elements((select j from f)->'logins') l
          union select s.user_id from auth.sessions s where host(s.ip) in (select jsonb_array_elements_text((select j from f)->'ips'))) x
    left join public.users u on u.id = x.user_id left join auth.users a on a.id = x.user_id;
SQL
facts=$( { echo 'begin;'; cat "$T/who.sql"; cat <<'SQL'
select concat_ws('|', count(*) between 1 and 2, coalesce(bool_or(staff), false), coalesce(bool_or(test), false), coalesce(bool_and(after_burst), false),
  coalesce(bool_and(same_email), false), coalesce(bool_or(sessions_there > 0), false), to_regprocedure('extensions.crypt(text,text)') is not null,
  coalesce(bool_and(on_record), false), coalesce(bool_or(auth_email is null or auth_email = ''), false)) from who;
rollback;
SQL
} | db | tail -1)
[ -n "$facts" ] || { echo "the database answered: no"; exit 1; }
IFS='|' read -r few staff test after same open tools rec none <<< "$facts"
say "one or two logins were found" "${few:-}"
say "one of them is staff or an Admin" "${staff:-}"
say "one of them is our own test login" "${test:-}"
say "each was let in after 20 or more refusals" "${after:-}"
say "each still has the email address of its record" "${same:-}"
say "each has a customer record" "${rec:-}"
say "one of them signs in without an email address" "${none:-}"
say "one of them still has an open session from there" "${open:-}"
say "the server can replace a password" "${tools:-}"
[ "$MODE" = lock ] || { echo "nothing was changed: yes"; exit 0; }
[ "$few|$staff|$test|$after|$tools" = 't|f|f|t|t' ] || { echo "locked: no"; exit 1; }
# one transaction: the password, the sessions and the To do together; the last check divides by zero, which undoes all of it, when
# a session is left, the To do is not open, or these logins were locked before (a second run never replaces a new password)
done=$( { echo 'begin;'; cat "$T/who.sql"; cat <<'SQL'
select 1 / (not exists (select 1 from public.tasks where dedupe_key = (select 'sign_in_lock:' || md5(string_agg(user_id::text, ',' order by user_id)) from who)))::int;
update auth.users a set encrypted_password = extensions.crypt(encode(extensions.gen_random_bytes(32), 'hex'), extensions.gen_salt('bf', 10)), updated_at = now() from who w where a.id = w.user_id;
delete from auth.sessions s using who w where s.user_id = w.user_id;
insert into public.tasks (queue, task_type, title, detail, priority, status, dedupe_key)
select 'admin', 'sign_in_security', 'Check a customer login we locked ' || to_char(now() at time zone 'America/Toronto', 'Mon FMDD HH24:MI:SS'),
       'Someone may have guessed the password of: ' || string_agg(format('%s (%s), login made %s: %s; %s open sessions ended, %s of them from that address%s', coalesce(nullif(w.full_name, ''), 'No customer record'), coalesce(w.email, w.auth_email, 'no email'), w.made, coalesce(w.story, 'open session from that address'), w.sessions, w.sessions_there,
         case when not w.same_email then format('. The sign-in address (%s) is not the address on the customer record (%s), so NO email was sent: find out which one is the customer''s before anyone resets the password', coalesce(w.auth_email, 'none'), coalesce(w.email, 'none')) else '. The email to set a new password was asked for; if it did not arrive, use Forgot password on the sign-in page' end), E'\n')
       || E'\nThe login is signed out everywhere and needs a new password. Look at what changed on the account since then, and call the customer. Keep this private.',
       'high', 'open', 'sign_in_lock:' || md5(string_agg(w.user_id::text, ',' order by w.user_id)) from who w;
select 1 / ((select count(*) from auth.sessions s join who w on w.user_id = s.user_id) = 0 and exists (select 1 from public.tasks t where t.status = 'open' and t.queue = 'admin'
  and t.dedupe_key = (select 'sign_in_lock:' || md5(string_agg(user_id::text, ',' order by user_id)) from who)))::int;
commit;
select 'done|t';
select 'emails|' || string_agg(email, ',') from who where same_email;
SQL
} | db)
ok=f; grep -q '^done|t' <<< "$done" && ok=t
say "signed out, password replaced, Admin To do added" "$ok"
[ "$ok" = t ] || exit 1
grep -q '^emails|.' <<< "$done" || { echo "the new password email was held back, the address differs: yes"; exit 0; }
# the same email the website's "Forgot password" sends, asked for by the website's own server
sed -n 's/^emails|//p' <<< "$done" | docker exec -i carmacars-web node -e '
  const base = String(process.env.NEXT_PUBLIC_SUPABASE_URL).replace(/\/$/, ""), key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const to = encodeURIComponent(String(process.env.NEXT_PUBLIC_APP_URL).replace(/\/$/, "") + "/auth/callback?next=/update-password");
  let s = ""; process.stdin.on("data", (d) => { s += d; }).on("end", async () => {
    const r = await Promise.all(s.trim().split(",").filter(Boolean).map((email) => fetch(`${base}/auth/v1/recover?redirect_to=${to}`, { method: "POST",
      headers: { apikey: key, authorization: `Bearer ${key}`, "content-type": "application/json" }, body: JSON.stringify({ email }), signal: AbortSignal.timeout(20000) }).then((x) => x.ok, () => false)));
    process.exit(r.length && r.every(Boolean) ? 0 : 1); });' > /dev/null 2>&1 && echo "the new password email was accepted: yes" || { echo "the new password email was accepted: no"; exit 1; }
