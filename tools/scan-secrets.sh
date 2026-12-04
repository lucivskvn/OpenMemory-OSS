#!/usr/bin/env bash
# Repo-wide hardcoded-secret scan using the authenticated SonarQube CLI.
# Scans each source tree separately because a single monolithic invocation
# exceeds the CLI's internal 60s timeout; node_modules trees are excluded.
set -euo pipefail

if ! command -v sonar >/dev/null 2>&1; then
    echo "The SonarQube CLI is required; see docs/quality-scanners.md." >&2
    exit 2
fi

failures=0
scan_tree() {
    local tree="$1"
    shift
    echo "== $tree"
    if ! timeout 90 sonar analyze secrets "$tree" "$@" 2>&1 | tail -1; then
        echo "FAILED: $tree" >&2
        failures=$((failures + 1))
    fi
}

scan_tree src
scan_tree apps --exclude apps/vscode-extension/node_modules
scan_tree packages
scan_tree tools
scan_tree benchmarks
scan_tree dashboard --exclude dashboard/node_modules
for integration in integrations/*/; do
    scan_tree "$integration" --exclude "${integration}node_modules"
done

if (( failures > 0 )); then
    echo "$failures tree(s) failed to scan." >&2
    exit 1
fi
echo "All trees scanned: no secrets found."
