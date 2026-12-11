#!/usr/bin/env bash
# REQ-275: finished helper worktrees go away by themselves, and the build machine's disk is watched.
# A helper worktree is finished when its branch is pushed (the remote branch holds its newest commit) or merged into the
# integration branch, and nothing in it is uncommitted. Such a worktree is removed (its linked folder and any node_modules
# link in it); the branch itself stays, so nothing pushed is lost. A worktree with uncommitted work, a locked one, one on
# no branch and the main checkout are never touched.
# Then the disk: when the free space of the volume holding the repository is under the floor, it prints an ALERT line
# (and a GitHub warning in a workflow) and exits 1.
#
#   scripts/dev/clean-helpers.sh [--dry] [--base <ref>]
#   DISK_FLOOR_FREE_PCT   the floor, in percent free (15: the server already warns at 85% used, infra/vps/bin/health-local)
#   DISK_PATH             the volume to check (the repository's folder)
# Run after every push by .githooks/pre-push (enable once: git config core.hooksPath .githooks) and by hand.
set -uo pipefail
DRY=0; BASE="origin/r50-hotfix2"
while [ $# -gt 0 ]; do
  case "$1" in
    --dry) DRY=1; shift ;;
    --base) BASE="$2"; shift 2 ;;
    *) echo "unknown argument $1" >&2; exit 2 ;;
  esac
done
FLOOR="${DISK_FLOOR_FREE_PCT:-15}"
REPO="$(git rev-parse --show-toplevel 2>/dev/null)" || { echo "not inside a git repository" >&2; exit 2; }
DISK_PATH="${DISK_PATH:-$REPO}"
say() { if [ -n "${GITHUB_ACTIONS:-}" ]; then echo "::notice title=helpers::$*"; else echo "$*"; fi; }

removed=0
path=""; head=""; branch=""; locked=0; first=1
finish() {
  [ -z "$path" ] && return
  if [ "$first" = 1 ]; then first=0; path=""; return; fi   # the first entry is the main checkout
  if [ -z "$branch" ]; then say "keep    $path (no branch)"; path=""; return; fi
  if [ "$locked" = 1 ]; then say "keep    $path (locked)"; path=""; return; fi
  if [ -n "$(git -C "$path" status --porcelain 2>/dev/null)" ]; then say "keep    $path (uncommitted work)"; path=""; return; fi
  local why=""
  if git show-ref --verify --quiet "refs/remotes/origin/$branch" && git merge-base --is-ancestor "$head" "origin/$branch" 2>/dev/null; then why="pushed"
  elif git rev-parse --verify --quiet "$BASE" >/dev/null && git merge-base --is-ancestor "$head" "$BASE" 2>/dev/null; then why="merged into $BASE"; fi
  if [ -z "$why" ]; then say "keep    $path ($branch is not pushed)"; path=""; return; fi
  if [ "$DRY" = 1 ]; then say "would remove $path ($branch $why)"
  elif git worktree remove "$path" 2>/dev/null; then say "removed $path ($branch $why)"; removed=$((removed + 1))
  else say "keep    $path (git could not remove it)"; fi
  path=""
}
while IFS= read -r line; do
  case "$line" in
    "worktree "*) finish; path="${line#worktree }"; head=""; branch=""; locked=0 ;;
    "HEAD "*) head="${line#HEAD }" ;;
    "branch "*) branch="${line#branch refs/heads/}" ;;
    "locked"*) locked=1 ;;
  esac
done < <(git -C "$REPO" worktree list --porcelain; echo "worktree ")
git -C "$REPO" worktree prune
say "$removed finished helper worktree(s) removed"

free=$(df -P "$DISK_PATH" | awk 'NR==2 { gsub("%", "", $5); print 100 - $5 }')
if [ "${free:-0}" -lt "$FLOOR" ]; then
  msg="ALERT disk: ${free}% free on $DISK_PATH, under the floor of ${FLOOR}%. Remove old builds, node_modules and caches."
  if [ -n "${GITHUB_ACTIONS:-}" ]; then echo "::warning title=disk::$msg"; else echo "$msg" >&2; fi
  exit 1
fi
say "disk: ${free}% free, floor ${FLOOR}%"
