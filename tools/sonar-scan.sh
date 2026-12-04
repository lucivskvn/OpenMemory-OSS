#!/usr/bin/env bash
# Scan this repository with the official SonarQube scanner.
# Default mode uploads to the bound SonarCloud project using the SonarQube CLI
# keychain token; SONAR_LOCAL=1 scans against the local server instead.
set -euo pipefail

image="sonarsource/sonar-scanner-cli@sha256:8bb84373f00346f9a579adb7ccb2999f8cd050ab7167fa9ae08a16069de03c84"
keychain="${SONARQUBE_CLI_KEYCHAIN_FILE:-$HOME/.sonar/sonarqube-cli/keychain.json}"
host_url="https://sonarcloud.io"
network_args=()
scanner_props=()

if [[ "${SONAR_LOCAL:-0}" == "1" ]]; then
    host_url="http://127.0.0.1:9000"
    network_args=(--network host)
    status="$(curl --silent --show-error --fail "$host_url/api/system/status")" || {
        echo "SonarQube is not reachable at $host_url. Start it with pnpm sonar:start." >&2
        exit 1
    }
    if ! printf '%s' "$status" | grep -Eq '"status"[[:space:]]*:[[:space:]]*"UP"'; then
        echo "SonarQube is still starting; wait for /api/system/status to report UP." >&2
        exit 1
    fi
else
    branch="$(git rev-parse --abbrev-ref HEAD 2>/dev/null || true)"
    if [[ -n "$branch" && "$branch" != "HEAD" && "$branch" != "main" ]]; then
        scanner_props=("-Dsonar.branch.name=$branch")
    fi
fi

if [[ -z "${SONAR_TOKEN:-}" ]]; then
    if [[ ! -f "$keychain" ]]; then
        echo "No SONAR_TOKEN and no SonarQube CLI keychain; run 'sonar auth login' first." >&2
        exit 2
    fi
    SONAR_TOKEN="$(jq -er '.tokens["sonarcloud.io"] // empty' "$keychain" 2>/dev/null || true)"
    if [[ -z "$SONAR_TOKEN" ]]; then
        echo "No SonarCloud token in the keychain; run 'sonar auth login' first." >&2
        exit 2
    fi
fi

export SONAR_TOKEN
docker run --rm "${network_args[@]}" \
    --env SONAR_HOST_URL="$host_url" \
    --env SONAR_TOKEN \
    --env SONAR_SCANNER_JAVA_OPTS=-Xmx384m \
    --volume "$PWD:/usr/src" \
    --workdir /usr/src \
    "$image" "${scanner_props[@]}"
scan_status=$?
unset SONAR_TOKEN
exit "$scan_status"
