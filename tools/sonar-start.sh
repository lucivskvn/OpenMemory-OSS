#!/usr/bin/env bash
set -euo pipefail

container="openmemory-sonarqube"
image="sonarqube@sha256:94ee8e7807f7eabc591eb00000a71d6d4e13327e631a3af0cd9b8abe2d3d6be6"

if ! command -v docker >/dev/null 2>&1; then
    echo "Docker is required to run SonarQube Community Build." >&2
    exit 2
fi

if docker container inspect "$container" >/dev/null 2>&1 \
    && [[ "$(docker inspect --format '{{.State.Running}}' "$container")" == "true" ]]; then
    echo "$container is already running."
    exit 0
fi

available_kib="$(awk '$1 == "MemAvailable:" { print $2 }' /proc/meminfo)"
minimum_kib=$((4 * 1024 * 1024))
if [[ ! "$available_kib" =~ ^[0-9]+$ ]] || (( available_kib < minimum_kib )); then
    echo "SonarQube requires at least 4 GiB RAM headroom; refusing to start." >&2
    echo "Currently available: ${available_kib:-unknown} KiB." >&2
    exit 1
fi

map_count="$(sysctl -n vm.max_map_count)"
file_max="$(sysctl -n fs.file-max)"
if (( map_count < 524288 )); then
    echo "vm.max_map_count must be at least 524288 (currently $map_count)." >&2
    exit 1
fi
if (( file_max < 131072 )); then
    echo "fs.file-max must be at least 131072 (currently $file_max)." >&2
    exit 1
fi
if (( $(ulimit -n) < 131072 )); then
    echo "The current open-file limit must be at least 131072." >&2
    exit 1
fi
if (( $(ulimit -u) < 8192 )); then
    echo "The current process/thread limit must be at least 8192." >&2
    exit 1
fi

if docker container inspect "$container" >/dev/null 2>&1; then
    docker start "$container"
else
    docker run --detach \
        --name "$container" \
        --restart unless-stopped \
        --publish 127.0.0.1:9000:9000 \
        --memory=4g \
        --memory-swap=4g \
        --cpus=2 \
        --ulimit nofile=131072:131072 \
        --ulimit nproc=8192:8192 \
        --volume openmemory_sonar_data:/opt/sonarqube/data \
        --volume openmemory_sonar_extensions:/opt/sonarqube/extensions \
        --volume openmemory_sonar_logs:/opt/sonarqube/logs \
        "$image"
fi

echo "SonarQube is starting on http://127.0.0.1:9000."
echo "Wait for /api/system/status to report UP before running pnpm scan:sonar."
