#!/usr/bin/env bash
# REQ-088: runs on our CI runner before every job (ACTIONS_RUNNER_HOOK_JOB_STARTED, set by install-ci-runner.sh).
# A pull request from outside brings its own workflow file, so "runs-on" in ours cannot keep it off this machine. This
# does: a job starts only for an event that needs write access to our repository. Anything else fails here, before its
# first step. The event comes from the runner's own payload file, which a workflow cannot change before this runs.
set -euo pipefail
REPO="${CI_GUARD_REPO:-carmacars/carmacars}"
refuse() { echo "This runner does not take this job: $1" >&2; exit 1; }
[ "${GITHUB_REPOSITORY:-}" = "$REPO" ] || refuse "another repository"
case "${GITHUB_EVENT_NAME:-}" in push|schedule|workflow_dispatch|workflow_run) ;; *) refuse "event ${GITHUB_EVENT_NAME:-unknown}" ;; esac
[ -f "${GITHUB_EVENT_PATH:-}" ] || refuse "no event file"
jq -e --arg r "$REPO" '
  (has("pull_request") or has("issue")) == false
  and .repository.full_name == $r
  and (has("workflow_run") == false or .workflow_run.head_repository.full_name == $r)' "$GITHUB_EVENT_PATH" >/dev/null \
  || refuse "it comes from a pull request or a fork"
