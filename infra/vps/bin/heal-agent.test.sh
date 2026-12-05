#!/usr/bin/env bash
# REQ-288: a short database blip never rolls the site back to an older build. Runs the real heal-agent against a fake
# `docker`: the new build is unhealthy for 5 minutes (the site's health answer reads the database) within 30 minutes of a deploy.
#   database away  -> no rollback (the new build stays; the database comes back and the site with it)
#   database up    -> the build that stays unhealthy goes back to the previous one (the safety net still works)
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
fail=0
check() { if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: got '$2', want '$3'"; fail=1; fi; }

run_case() { # name db(up|down) -> prints the build tag the server is on afterwards
  local root bin
  root="$(mktemp -d)"; bin="$root/bin"; mkdir -p "$bin" "$root/web" "$root/state/heal"
  printf 'WEB_IMAGE_TAG=newbuild\nCRON_ENABLED=1\n' > "$root/web/.env"
  echo oldbuild > "$root/web/previous-tag"
  date -u -d '5 minutes ago' +%Y-%m-%dT%H:%M:%SZ > "$root/state/web-deployed-at"
  echo 5 > "$root/state/heal/web-bad"
  # the agent restarts first and goes back only when the restart did not help: a restart 2 minutes ago (the case that used to roll back)
  date -u -d '2 minutes ago' +%Y-%m-%dT%H:%M:%SZ > "$root/state/heal/last-local-restart"
  echo unhealthy > "$root/health"; : > "$root/calls"
  cat > "$bin/docker" <<FAKE
#!/usr/bin/env bash
R="$root"
case "\$1" in
  inspect)
    case "\$*" in
      *carmacars-web*) cat "\$R/health" ;;
      *supabase-caddy*) echo true ;;
      *) exit 1 ;;
    esac ;;
  image) exit 0 ;;
  exec) if [ "$2" = down ]; then exit 1; fi; case "\$*" in *"select 1"*) echo 1 ;; *"max_connections"*) echo 1 ;; *"authenticator"*) echo 0 ;; *" -c "*) ;; *) cat > /dev/null ;; esac ;;
  compose) echo "compose \$*" >> "\$R/calls"; echo healthy > "\$R/health" ;;
  restart) echo "restart \$*" >> "\$R/calls"; echo healthy > "\$R/health" ;;
  *) exit 1 ;;
esac
FAKE
  chmod +x "$bin/docker"
  PATH="$bin:$PATH" CARMACARS_DIR="$root" timeout 30 bash "$HERE/heal-agent" > "$root/out" 2>&1
  echo "$(grep '^WEB_IMAGE_TAG=' "$root/web/.env" | cut -d= -f2) $(grep -c '^compose' "$root/calls" || true) $(grep -c '^restart' "$root/calls" || true)"
  [ -n "${KEEP:-}" ] && echo "kept $root" >&2 || rm -rf "$root"
}

read -r tag compose restarts <<< "$(run_case blip down)"
check "database away: the new build stays" "$tag" newbuild
check "database away: no start of the older build" "$compose" 0
check "database away: no second restart inside 15 minutes" "$restarts" 0
read -r tag compose restarts <<< "$(run_case real up)"
check "database up and the build unhealthy: back to the previous build" "$tag" oldbuild
exit $fail
