#!/usr/bin/env bash
set -euo pipefail

container="openmemory-sonarqube"
if ! docker container inspect "$container" >/dev/null 2>&1; then
    echo "$container does not exist."
    exit 0
fi

docker stop "$container"
echo "Stopped $container; persistent analysis volumes were kept."
