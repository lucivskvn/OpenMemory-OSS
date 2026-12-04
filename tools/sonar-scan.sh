#!/usr/bin/env bash
set -euo pipefail

image="sonarsource/sonar-scanner-cli@sha256:8bb84373f00346f9a579adb7ccb2999f8cd050ab7167fa9ae08a16069de03c84"
status="$(curl --silent --show-error --fail http://127.0.0.1:9000/api/system/status)" || {
    echo "SonarQube is not reachable at 127.0.0.1:9000. Start it with pnpm sonar:start." >&2
    exit 1
}
if ! printf '%s' "$status" | grep -Eq '"status"[[:space:]]*:[[:space:]]*"UP"'; then
    echo "SonarQube is still starting; wait for /api/system/status to report UP." >&2
    exit 1
fi

read -r -s -p "SonarQube project token: " sonar_token
printf '\n'
if [[ -z "$sonar_token" ]]; then
    echo "A project analysis token is required." >&2
    exit 2
fi

SONAR_TOKEN="$sonar_token" docker run --rm --network host \
    --env SONAR_HOST_URL=http://127.0.0.1:9000 \
    --env SONAR_TOKEN \
    --volume "$PWD:/usr/src" \
    --workdir /usr/src \
    "$image"
scan_status=$?
unset sonar_token
exit "$scan_status"
