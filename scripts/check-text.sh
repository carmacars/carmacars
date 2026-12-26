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
# no document the partner reads names the owner's other businesses (Almash REQ-042)
node scripts/check-partner-docs.mjs
node scripts/check-checkin-wording.mjs
# a server page passes only server actions to client components (Dec 11, /owner/sign/forms)
node scripts/check-server-props.mjs
# no placeholder label ships in a public asset (Dec 12: "STAND-IN HOME HERO CAR ON LOCATION" showed on the live home hero)
# REQ-1320 (Dec 25: the copies in storage still had it on /how-it-works and /contact): the drawings they are made from too
if git grep -Il "STAND-IN" -- web/public prototype/assets apps | grep -v "\.mjs$" | grep .; then
  echo "TEXT CHECK FAILED: a public asset carries the placeholder label STAND-IN (remove it or use the real photo)"
  exit 1
fi
# the phone number comes from Site settings, never from the code, the apps or the guides (REQ-104). Tests, generated files and the
# App Store's own review form keep a number; the emails' sample values are not sent.
OUR_NUMBER="$(git ls-files -z -- web/src web/scripts web/custom-worker.ts apps docs/guides scripts \
  | xargs -0 grep -l -I -E '289[-. )]{0,2}312[-. ]?5991' -- 2>/dev/null \
  | grep -v -E '\.test\.ts$|^web/src/generated/|^apps/[^/]+/store/|^scripts/personal-details-allow\.json$' || true)"
if [ -n "$OUR_NUMBER" ]; then
  echo "TEXT CHECK FAILED: our phone number is written in the code (use Site settings; {{support_phone}} in a guide):"; echo "$OUR_NUMBER"; exit 1
fi
# the owner's standing requirements: ids, status, Done when, proof and test for done items
node scripts/check-requirements.mjs
# the Admin progress board lists every requirement of that file (REQ-530)
node web/scripts/requirements-board.mjs --check
# the old lot address never comes back (REQ-319, 5041 moved it to 1940 Eglinton Ave E): screens, emails, guides, apps and
# every migration after 5041. The Turo sample email keeps the address Turo printed then.
OLD_ADDR="$(git ls-files -z -- web/src emails apps docs/guides supabase/migrations \
  | xargs -0 grep -l -I -i -E '1570 Midland|1940 Eglinton' -- 2>/dev/null \
  | grep -v -E '^web/src/features/turo/samples/' \
  | awk -F/ '$1 != "supabase" || ($3+0) > 7242' || true)"
if [ -n "$OLD_ADDR" ]; then
  echo "$OLD_ADDR"
  echo "TEXT CHECK FAILED: an old lot address is back (REQ-319, REQ-1202); use the site settings address"
  exit 1
fi
# every date field is the shared picker (web/src/components/DateInput.tsx), never a native date, time or month box (REQ-438)
NATIVE_DATE="$(git ls-files -z -- web/src | xargs -0 grep -n -I -E '<input[^>]*type="(date|datetime-local|time|month|week)"' -- 2>/dev/null \
  | grep -v -E '^web/src/components/DateInput\.tsx:' || true)"
if [ -n "$NATIVE_DATE" ]; then
  echo "$NATIVE_DATE"
  echo "TEXT CHECK FAILED: a native date input (REQ-438); use DateInput or TypedInput from web/src/components/DateInput.tsx"
  exit 1
fi
echo "TEXT CHECK PASSED"
