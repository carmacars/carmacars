#!/usr/bin/env bash
# PCI DSS 2.2.2 (REQ-1408): no vendor default account can be used on the server. Read only, run as root on the server by
# vps-ops default-accounts. The logs are public, so it prints one verdict and never says which check did not pass.
set -uo pipefail
bad=0
need() { "$@" > /dev/null 2>&1 || bad=1; }
refuse() { if "$@" > /dev/null 2>&1; then bad=1; fi; }

# sign-in to the server: keys only, never root
conf=$(sshd -T 2>/dev/null) || bad=1
need grep -qx 'passwordauthentication no' <<< "$conf"
need grep -qx 'permitrootlogin no' <<< "$conf"
need grep -qx 'kbdinteractiveauthentication no' <<< "$conf"
# no account of the operating system has a password that works
[ -r /etc/shadow ] || bad=1
[ -z "$(awk -F: '$2 !~ /^[!*]/ { print $1 }' /etc/shadow)" ] || bad=1

# the database: running, its password is ours, and the vendor's published passwords are refused over the network
ip=$(docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}' supabase-db 2>/dev/null | cut -d' ' -f1)
if [ -z "$ip" ]; then bad=1; else
  own=$(docker exec supabase-db printenv POSTGRES_PASSWORD 2>/dev/null)
  [ "${#own}" -ge 32 ] || bad=1
  try() { docker exec -e PGPASSWORD="$2" -e PGCONNECT_TIMEOUT=5 supabase-db psql -h "$ip" -U "$1" -d postgres -XAtqc 'select 1'; }
  need try postgres "$own"   # the way in works, so a refusal below means the password was wrong
  for role in postgres supabase_admin authenticator; do
    for p in postgres password supabase your-super-secret-and-long-postgres-password; do refuse try "$role" "$p"; done
  done
fi

# the database's admin screens answer on the server itself only (an empty address means every address)
for c in supabase-studio supabase-meta; do
  ports=$(docker inspect -f '{{range $p, $b := .HostConfig.PortBindings}}{{range $b}}[{{.HostIp}}]{{"\n"}}{{end}}{{end}}' "$c" 2>/dev/null) || { bad=1; continue; }
  [ -z "$(grep -vxF '[127.0.0.1]' <<< "$ports" | grep .)" ] || bad=1
done

# the media server does not use its sample key
if [ -f /opt/carmacars/livekit/livekit.yaml ]; then refuse grep -qE '^[[:space:]]*devkey:' /opt/carmacars/livekit/livekit.yaml; fi

if [ "$bad" = 0 ]; then echo 'default accounts: PASS'; else echo 'default accounts: to be read on the server'; fi
