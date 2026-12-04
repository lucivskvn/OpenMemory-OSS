<!--
     __                      __  ___
    / /   ____  ____  ____ _/  |/  /__  ____ ___  ____  _______  __
   / /   / __ \/ __ \/ __ `/ /|_/ / _ \/ __ `__ \/ __ \/ ___/ / / /
  / /___/ /_/ / / / / /_/ / /  / /  __/ / / / / / /_/ / /  / /_/ /
 /_____/\____/_/ /_/\__, /_/  /_/\___/_/ /_/ /_/\____/_/   \__, /
                     /____/                                 /____/

 cavira oss (c) 2026  -  nullure (c) 2026
 ==========================================================
 file  : docs/api.md
 usage : documents LongMemory api
-->

# Self-hosted API

LongMemory includes a dependency-free HTTP server built on the same `createMemory` engine as the package API and CLI. The server uses SQLite by default and listens on `127.0.0.1:7331`.

## Start the server

```bash
pnpm serve
```

For a built package:

```bash
node --env-file=.env dist/server/index.js
```

The server does not auto-load `.env`; `--env-file` is required when configuration comes from that file. Without it the process silently uses environment variables and built-in defaults only.

## Environment

| Variable                                 | Default           | Description                                    |
| ---------------------------------------- | ----------------- | ---------------------------------------------- |
| `LONGMEMORY_DB_PATH`                     | `./longmemory.db` | SQLite database path                           |
| `LONGMEMORY_PORT`                        | `7331`            | HTTP port                                      |
| `LONGMEMORY_API_KEY`                     | unset             | Optional API key for all `/v1/*` routes        |
| `LONGMEMORY_ENABLE_COLD_LOG`             | `false`           | Persist raw events to the cold log             |
| `LONGMEMORY_ENABLE_CONSOLIDATION`        | `false`           | Enable automatic consolidation                 |
| `LONGMEMORY_STRICT_CONFIDENCE_THRESHOLD` | `0.5`             | Strict recall confidence threshold from 0 to 1 |
| `LONGMEMORY_GROUNDING_THRESHOLD`         | `0.6`             | World-grounded recall threshold from 0 to 1    |

`LONGMEMORY_HOST` is also supported and defaults to `127.0.0.1`.

## Responses

Successful responses use one envelope:

```json
{
    "data": {},
    "meta": { "duration_ms": 1.42 }
}
```

Every response also includes a `Server-Timing` header. Errors do not expose stack traces or internal exception details:

```json
{
    "error": {
        "code": "validation_error",
        "message": "mode is required"
    },
    "meta": { "duration_ms": 0.18 }
}
```

JSON request bodies are limited to 1 MiB and must use `Content-Type: application/json`.

## Authentication

When `LONGMEMORY_API_KEY` is set, send the key as either a bearer token or `X-API-Key` header:

```bash
curl http://127.0.0.1:7331/v1/stats \
  -H "Authorization: Bearer $LONGMEMORY_API_KEY"
```

The health endpoint remains unauthenticated so container and hosting health checks can use it.

Two authentication modes exist:

- **Control mode** — when a control database is configured, every request must carry a bearer token issued by the control plane, and each token resolves to its own user, team, and space scope.
- **Legacy mode** — without a control database, a single `LONGMEMORY_API_KEY` (or no key at all, for local use) maps every request to one shared legacy identity. This mode is retained for self-hosted and embedded deployments that predate the control plane; it is not deprecated and has no removal date, but new multi-user deployments should configure control mode for per-request identity and space isolation.

## Health

```http
GET /health
```

The response reports engine readiness, active store type, and current store statistics.

## Ingest

```http
POST /v1/ingest
Content-Type: application/json
```

```json
{
    "user_id": "u1",
    "text": "I prefer tea",
    "at": 1767225600000,
    "world": "personal",
    "tags": ["preference"]
}
```

The response is the core `IngestResult`, including the immutable node, executable edges, memory diff, and 14-step ingest trace.

An optional `source` object attributes the event to an external system and routes it through grounding analysis. When present it is strictly validated: `id` must be a non-empty string, `kind` must be one of `tool`, `api`, `document`, `database`, `sensor`, `worlddb`, or `manual`, and `reliability` must be a finite number between 0 and 1. Invalid shapes are rejected with `400 validation_error` before any storage or exocortex processing:

```json
{
    "text": "The deploy finished",
    "source": { "id": "ci-pipeline", "kind": "tool", "reliability": 0.9 }
}
```

## Recall

```http
POST /v1/recall
Content-Type: application/json
```

Recall mode is required and must be one of `strict`, `historical`, `associative`, or `world_grounded`.

`now` is the evaluation clock (defaults to the server time). `at` is an as-of override: for `strict`, `associative`, and `world_grounded` it replaces `now` as the instant freshness, decay, and gates evaluate against; for `historical` it is an alias for `valid_time` (when the fact was true in the world). `recorded_time` is the separate bitemporal axis for when the system learned the fact.

Strict recall:

```json
{
    "text": "what do I prefer",
    "mode": "strict",
    "now": 1775001600000,
    "k": 5
}
```

Historical recall uses the same endpoint:

```json
{
    "text": "what did I prefer",
    "mode": "historical",
    "now": 1775001600000,
    "valid_time": 1767225600001
}
```

Without a `permission_context`, recall reads public memories and the default
project: the configured project (`LONGMEMORY_PROJECT_ID`), or else the name of
the server process's working directory. That is the project a
`longmemory_ingest` without `project_id` writes to, so the API finds what agents
store. A `permission_context` replaces this default: recall then reads only the
projects, teams, users and sources it names.

## Project context

```http
POST /v1/project/context
Content-Type: application/json
Authorization: Bearer $LONGMEMORY_API_KEY
```

Returns the same bounded `longmemory.project-context.v1` coding brief as
`longmemory project context`. The requested project must already exist; the
route is read-only and never creates a project hierarchy. The API key fixes the
server identity used for governed asset access, so callers cannot impersonate a
different user through request fields.

```json
{
    "task": "review the release",
    "project_id": "current",
    "agent": "opencode",
    "framework": "opencode",
    "token_budget": 2048
}
```

## Explain

```http
GET /v1/explain/:id
```

Returns the memory, incoming and outgoing executable edges, and its in-process ingest trace. A missing memory returns `404 memory_not_found`.

## Worlds and entities

```http
GET /v1/worlds/:id
GET /v1/entities/:id
```

These routes return the public world or entity object and return a clean `404` when the identifier is unknown.

## Timeline

```http
GET /v1/timeline?valid_time=1767225600001&world_id=world%3Apersonal
```

Supported query parameters are `text`, `now`, `valid_time`, `recorded_time`, `world_id`, and `entity_names`. Entity names may be repeated or comma-separated.

Without any `permission_*` parameter, the timeline reads public memories and the default project, as recall does. Naming any `permission_*` parameter replaces that default.

## Stats

```http
GET /v1/stats
```

Returns store type and counts for nodes, edges, worlds, entities, grounded facts, and working memory, plus cold-log and consolidation status.
