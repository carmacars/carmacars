#!/usr/bin/env bash
# The guide sources export (docs/guides/src/export.py), into a folder of its own and with no screenshots: the guides
# workflow runs it after each deploy to crop the new screens, so a source that stops it is found before the deploy.
set -euo pipefail
src="$(cd "$(dirname "${BASH_SOURCE[0]}")/../docs/guides/src" && pwd)"
d="$(mktemp -d)"; trap 'rm -rf "$d"' EXIT
echo '{"screens":[]}' > "$d/manifest.json"
cd "$src"
GUIDE_SCREENS="$d" GUIDE_IMG="$d" GUIDE_CONTENT="$d" python3 -B export.py
