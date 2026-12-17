#!/usr/bin/env bash
# Text check: no em dash, and no en dash used as a sentence dash, in what we write.
#
#   scripts/check-text.sh
#
# Covers every tracked file under src/, docs/ (except docs/source/, which holds the signed
# source documents as received), supabase/ and README.md. Prints file:line for each hit and
# exits 1 if there is any. Rewrite the sentence with a comma, colon, period or parentheses.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

EM=$'\xe2\x80\x94'            # U+2014
EN_SPACED=$' \xe2\x80\x93 '   # U+2013 with a space on each side

HITS=0
while IFS= read -r -d '' f; do
  case "$f" in docs/source/*) continue ;; esac
  [ -f "$f" ] || continue
  if out="$(LC_ALL=C grep -n -I -e "$EM" -e "$EN_SPACED" -- "$f")"; then
    while IFS= read -r line; do
      echo "$f:$line"
      HITS=$((HITS + 1))
    done <<< "$out"
  fi
done < <(git ls-files -z -- src docs supabase README.md)

if [ "$HITS" -gt 0 ]; then
  echo "TEXT CHECK FAILED: $HITS line(s) with an em dash or a spaced en dash"
  exit 1
fi
# every change record belongs to a release note of the investor Updates page (release 29)
node scripts/check-release-notes.mjs
node scripts/check-test-fixtures.mjs
# the SEO templates say what we do, never what we lack (release 36; web/src/features/seo/copy-lint.ts)
node --experimental-strip-types --no-warnings scripts/check-seo-copy.mjs
# no email, banner or screen text names Supabase, Resend or Cloudflare to customers or staff (REQ-198)
node scripts/check-vendor-names.mjs
node scripts/check-checkin-wording.mjs
# a server page passes only server actions to client components (Dec 11, /owner/sign/forms)
node scripts/check-server-props.mjs
# the owner's standing requirements: ids, status, Done when, proof and test for done items
node scripts/check-requirements.mjs
# the Admin progress board lists every requirement of that file (REQ-530)
node web/scripts/requirements-board.mjs --check
echo "TEXT CHECK PASSED"
