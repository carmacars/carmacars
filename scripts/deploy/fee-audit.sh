#!/usr/bin/env bash
# The fee check (0584, docs/changes/2026-11-06-plain-staff-emails.md): the month's owner invoices against each car's signed
# terms, on every production deploy as one annotation: whether every invoice matches, or how many do not. The run's log is
# public (REQ-1296): never an amount, an owner, a car or an invoice number. Admin > Money > Owner money > Debits shows which
# and why. Read only: nothing is changed.
#
#   scripts/deploy/fee-audit.sh [YYYY-MM-01]                    (in the deploy job; default: this month)
#   FEE_AUDIT_JSON='{...}' scripts/deploy/fee-audit.sh --offline  (the unit test: no database)
# Never fails the deploy: a read that fails is a warning.
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [ "${1:-}" = --offline ]; then j="${FEE_AUDIT_JSON:-}"
else
  m="${1:-}"; [[ -z "$m" || "$m" =~ ^[0-9]{4}-[0-9]{2}-01$ ]] || { echo "::warning title=fee check::not a month: $m"; exit 0; }
  arg=$([ -n "$m" ] && echo "'$m'::date" || echo "null")
  j=$("$HERE/sb.sh" sql "select public.server_owner_fee_audit($arg) as a" 2>/dev/null | jq -c '.[0].a // empty' 2>/dev/null) || j=''
fi
[ -n "$j" ] || { echo "::warning title=fee check::the owner invoices could not be read; Admin > Money > Owner money > Debits shows the fee check"; exit 0; }
n=$(jq '.problems | length' <<<"$j")
month=$(jq -r '.month' <<<"$j")
if [ "$n" = 0 ]; then
  msg="$month: every invoice matches the agreement."
  echo "::notice title=fee check::$msg"
else
  msg="$month: invoices that do not match the agreement: $n. Nothing was changed; Admin > Money > Owner money > Debits shows which and why."
  echo "::warning title=fee check ($n to look at)::$msg"
fi
if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then { echo "## Fee check"; echo; echo "$msg"; } >> "$GITHUB_STEP_SUMMARY"; fi
exit 0
