#!/usr/bin/env bash
# REQ-1148: new site keys for the agent accounts, made on the server (Admin > Agents "Set up all agents", migration 6341). A cc_live_
# secret per role; only its SHA-256 goes to the database, which revokes the earlier "office agent" keys and makes any missing agent
# account. The secrets are written only to $APP/agents.env (root, mode 600). Acting Admin: the one who last set up the agents.
# Usage (root, on the server): APP=/opt/carmacars/agents ROLES="cs sales ..." make-keys.sh   Prints nothing secret.
# SWITCH=on|off instead switches every role in ROLES on or off as that Admin (the same app.agent_set_role as Admin > Agents,
# training gate included), keeping each role's account, note and hourly limit, makes no key, and prints each role's state.
set -euo pipefail
: "${APP:?}" "${ROLES:?}"
PSQL="${PSQL:-docker exec -i supabase-db psql -U supabase_admin -d postgres -XAtq -v ON_ERROR_STOP=1}"
admin="$($PSQL <<'SQL'
select coalesce(
  (select updated_by from agent_roles where updated_by is not null
     and updated_by not in (select user_id from agent_roles where user_id is not null) order by updated_at desc limit 1),
  (select ur.user_id from user_roles ur join users u on u.id = ur.user_id
    where ur.role = 'admin' and u.status = 'active' and u.email not like '%@agents.invalid' order by ur.granted_at limit 1));
SQL
)"
[[ "$admin" =~ ^[0-9a-f-]{36}$ ]] || { echo "[agents] no Admin found to make the keys" >&2; exit 1; }
if [ -n "${SWITCH:-}" ]; then
  [[ "$SWITCH" =~ ^(on|off)$ ]] || { echo "[agents] SWITCH is on or off" >&2; exit 1; }
  [[ "$ROLES" =~ ^[a-z\ ]+$ ]] || { echo "[agents] bad role name" >&2; exit 1; }
  $PSQL -v admin="$admin" -v roles="$ROLES" -v on="$([ "$SWITCH" = on ] && echo true || echo false)" <<'SQL'
select public.server_agent_set_role(:'admin'::uuid, r.role, r.user_id, :'on'::boolean, r.note, r.max_per_hour) is not null
  from agent_roles r where r.role = any(string_to_array(:'roles', ' ')) order by r.role \g /dev/null
select r.role || ': ' || case when r.enabled then 'on' else 'off' end from agent_roles r order by r.role;
SQL
  exit 0
fi
json="{" lines="" sep=""
for r in $ROLES; do
  [[ "$r" =~ ^[a-z]+$ ]] || { echo "[agents] bad role name" >&2; exit 1; }
  s="cc_live_$(openssl rand -base64 32 | tr '+/' '-_' | tr -d '=\n')"
  h="$(printf %s "$s" | sha256sum | cut -d' ' -f1)"
  json="$json$sep\"$r\":{\"hash\":\"$h\",\"prefix\":\"${s:0:12}\"}"; sep=","
  lines="${lines}CARMA_KEY_${r^^}=$s"$'\n'
done
json="$json}"
$PSQL -v admin="$admin" -v h="$json" > /dev/null <<'SQL'
select public.server_agent_setup_make(:'admin'::uuid, :'h'::jsonb);
SQL
touch "$APP/agents.env"
umask 077
{ grep -v '^CARMA_KEY_' "$APP/agents.env" || true; printf %s "$lines"; } > "$APP/agents.env.new"
install -m 600 "$APP/agents.env.new" "$APP/agents.env"; rm -f "$APP/agents.env.new"
echo "[agents] new site keys made for: $ROLES (earlier office agent keys revoked)"
