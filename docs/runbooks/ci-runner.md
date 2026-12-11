# CI on our own runner (REQ-088)

Owner, Nov 27: CI should run on our server or only 2am to 7am Toronto, so GitHub minutes stay above zero, and the repo stays public until the runner is proven.

## What is built
- `.github/workflows/ci.yml`: the jobs fast, db-base, db, db-suite, e2e, e2e-report and lighthouse run on the label in the repository variable `CI_RUNNER`. When the variable is not set they run on GitHub's `ubuntu-24.04`, as before. Pull requests always use GitHub's runner, so code from a fork never runs on our machine. The deploy and AI review jobs stay on GitHub's runner because they hold the deploy secrets.
- `infra/vps/scripts/install-ci-runner.sh`: installs the runner as a service with the label `carma-ci`.
- The nightly full run already exists (REQ-783), so a 2am to 7am schedule needs no new code.

## Owner steps (3 clicks, one paste)
1. GitHub repo, Settings, Actions, Runners, New self-hosted runner, Linux. Copy the token (it lasts one hour).
2. On the CI machine as root: `./infra/vps/scripts/install-ci-runner.sh <token>`.
3. GitHub repo, Settings, Secrets and variables, Actions, Variables: add `CI_RUNNER` = `carma-ci`. Run a push to a release branch and check the jobs start on `carma-ci-1`.
Rollback: delete the variable.

## Risks to know before step 3
- The runner starts Postgres in Docker, so the `ghrunner` user is effectively root on that machine. Use a separate small server, not the production VPS. Docker also needs about 20 GB free.
- The repo is public. Only pushes to main, r50-hotfix2 and release/** reach the runner, and only people with write access can push there. Keep it that way. Do not make the runner pick up pull_request runs.
- Make the repo private only after one full run is green on the runner (REQ-181 holds until then).
