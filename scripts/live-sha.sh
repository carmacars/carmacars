#!/usr/bin/env bash
# REQ-1021: the commit the live website runs: the newest deploy-vps run whose "To the server" step succeeded (a later
# self-check failure does not undo the ship). Needs gh with a token that reads Actions. Prints the sha, or nothing.
set -euo pipefail
repo="${GITHUB_REPOSITORY:-carmacars/carmacars}"
for id in $(gh api "repos/$repo/actions/workflows/deploy-vps.yml/runs?per_page=15" --jq '.workflow_runs[] | select(.display_title == "deploy-vps deploy" and .status == "completed") | .id'); do
  ok=$(gh api "repos/$repo/actions/runs/$id/jobs" --jq '[.jobs[] | select(.name == "deploy-vps") | .steps[] | select((.name | startswith("To the server")) and .conclusion == "success")] | length')
  if [ "$ok" -gt 0 ]; then gh api "repos/$repo/actions/runs/$id" --jq .head_sha; exit 0; fi
done
