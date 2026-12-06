#!/usr/bin/env bash
# REQ-288: the running-build verdict. bash scripts/deploy/build-check.test.sh
set -uo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/build-check.sh"
fail=0
t() { local want="$1" text="$2"; shift 2; local out rc=0; out="$(build_verdict "$@")" || rc=$?
  if [ "$rc" = "$want" ] && grep -qF -- "$text" <<<"$out"; then echo "ok   $text"; else echo "FAIL $* -> rc $rc '$out'"; fail=1; fi; }
t 0 "the build this deploy shipped" abc123456789 abc123456789 ""
t 1 "went back from abc123456789 to the earlier build" abc123456789 def000000000 abc123456789
t 1 "not the one running" abc123456789 def000000000 ""
t 1 "no build is running" abc123456789 "" ""
exit $fail
