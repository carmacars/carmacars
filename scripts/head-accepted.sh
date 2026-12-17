#!/usr/bin/env bash
# Is this branch head accepted into a train? (REQ-783)  scripts/head-accepted.sh <branch>
# Yes only when branch-check.yml (or a full ci.yml run) passed on the branch's current head commit.
set -euo pipefail
b="${1:?usage: head-accepted.sh <branch>}"; repo="${GITHUB_REPOSITORY:-carmacars/carmacars}"
sha="$(gh api "repos/$repo/commits/$b" --jq .sha)"
for wf in branch-check.yml ci.yml; do
  ok="$(gh api "repos/$repo/actions/workflows/$wf/runs?head_sha=$sha&status=success&per_page=1" --jq '.total_count')"
  if [ "$ok" -ge 1 ]; then echo "accepted: $wf passed on $b at ${sha:0:9}"; exit 0; fi
done
echo "NOT accepted: no passing branch-check.yml or ci.yml on $b at ${sha:0:9}"; exit 1
