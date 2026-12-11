#!/usr/bin/env bash
# Test of scripts/dev/clean-helpers.sh in a throwaway repository: a pushed worktree goes, an unpushed one, one with
# uncommitted work and the main checkout stay, and the disk alert fires under the floor only.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.test GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.test
git init -q --bare "$T/remote.git"
git init -q -b main "$T/main"; cd "$T/main"
git remote add origin "$T/remote.git"; echo a > a; git add a; git commit -qm one; git push -q origin main
for b in pushed unpushed dirty; do git worktree add -q -b "$b" "$T/w-$b" main; echo "$b" > "$T/w-$b/f"; git -C "$T/w-$b" add f; git -C "$T/w-$b" commit -qm "$b"; done
git push -q origin pushed dirty
echo more > "$T/w-dirty/untracked"
git fetch -q origin
out=$(bash "$HERE/clean-helpers.sh" --base origin/main 2>&1) || { echo "$out"; echo "unexpected failure"; exit 1; }
echo "$out"
[ ! -d "$T/w-pushed" ] || { echo "the pushed worktree is still there"; exit 1; }
[ -d "$T/w-unpushed" ] && [ -d "$T/w-dirty" ] && [ -d "$T/main" ] || { echo "a worktree that must stay was removed"; exit 1; }
git show-ref --verify --quiet refs/heads/pushed || { echo "the branch must stay"; exit 1; }
echo "clean-helpers: only the pushed worktree was removed"
if env -u GITHUB_ACTIONS DISK_FLOOR_FREE_PCT=101 bash "$HERE/clean-helpers.sh" --base origin/main >/dev/null 2>"$T/err"; then echo "the disk alert did not fire"; exit 1; fi
grep -q '^ALERT disk' "$T/err" || { echo "no ALERT line"; exit 1; }
DISK_FLOOR_FREE_PCT=0 bash "$HERE/clean-helpers.sh" --base origin/main >/dev/null
echo "clean-helpers: the disk alert fires under the floor only"
