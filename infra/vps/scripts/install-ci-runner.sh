#!/usr/bin/env bash
# REQ-088: install a self-hosted GitHub Actions runner for CarmaCars CI (not the deploy job).
# Run as root on the CI machine: sudo ./install-ci-runner.sh <registration-token>
# The owner pastes the token from GitHub: repo Settings > Actions > Runners > New self-hosted runner.
# Needs: Docker (the database jobs start Postgres), curl, tar, jq. Creates the user "ghrunner", installs the
# runner in /opt/actions-runner with the label "carma-ci" and starts it as a systemd service.
set -euo pipefail
TOKEN="${1:?usage: install-ci-runner.sh <registration-token>}"
REPO_URL="${REPO_URL:-https://github.com/carmacars/carmacars}"
DIR=/opt/actions-runner
[ "$(id -u)" = 0 ] || { echo "run as root" >&2; exit 1; }
for c in docker curl tar jq; do command -v "$c" >/dev/null || { echo "missing: $c" >&2; exit 1; }; done
id ghrunner >/dev/null 2>&1 || useradd --create-home --shell /bin/bash ghrunner
usermod -aG docker ghrunner
mkdir -p "$DIR"; chown ghrunner:ghrunner "$DIR"
ver="$(curl -fsSL https://api.github.com/repos/actions/runner/releases/latest | jq -r .tag_name | sed 's/^v//')"
arch="$(uname -m)"; case "$arch" in x86_64) a=x64;; aarch64) a=arm64;; *) echo "unsupported $arch" >&2; exit 1;; esac
sudo -u ghrunner bash -c "cd $DIR && curl -fsSL -o r.tgz https://github.com/actions/runner/releases/download/v$ver/actions-runner-linux-$a-$ver.tar.gz && tar xzf r.tgz && rm r.tgz"
"$DIR/bin/installdependencies.sh"
sudo -u ghrunner bash -c "cd $DIR && ./config.sh --unattended --replace --url '$REPO_URL' --token '$TOKEN' --name carma-ci-1 --labels "${LABELS:-carma-ci}" --work _work"
# The guard refuses any job that a pull request or a fork started. Root owns it, outside the runner's folder.
install -o root -g root -m 0755 "$(dirname "$0")/ci-runner-job-guard.sh" /usr/local/lib/ci-runner-job-guard.sh
grep -q '^ACTIONS_RUNNER_HOOK_JOB_STARTED=' "$DIR/.env" 2>/dev/null || echo 'ACTIONS_RUNNER_HOOK_JOB_STARTED=/usr/local/lib/ci-runner-job-guard.sh' >> "$DIR/.env"
(cd "$DIR" && ./svc.sh install ghrunner && ./svc.sh start)
echo "Runner carma-ci-1 is online. Next, in the repo: Settings > Secrets and variables > Actions > Variables > New: CI_RUNNER = carma-ci"
echo "To go back to GitHub's runners, delete the variable CI_RUNNER."
