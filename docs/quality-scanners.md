# Static analysis setup

## Semgrep

Install the verified CLI version when it is not already available:

```sh
uv tool install 'semgrep==1.181.0'
```

The fast project-rule scan is offline:

```sh
pnpm scan:semgrep
```

The registry scan uses the TypeScript, JavaScript, and security-audit rulesets:

```sh
pnpm scan:semgrep:registry
```

Both scans write SARIF under `reports/security/` (gitignored), use two workers
and bounded per-file timeouts, and return non-zero when findings are reported.
The registry scan needs network access to download/update rules. Project-specific
rules live in `.semgrep/rules/`; `.semgrepignore` excludes generated output,
dependency trees, and desloppify state. The project rule set is a small,
maintainer-authored baseline, not a substitute for the registry scan.

## Desloppify

Install the scanner with its optional PNG badge dependency:

```sh
uv tool install --with 'pillow==13.0.0' 'desloppify==1.0'
```

Run `pnpm scan:desloppify` to refresh the local mechanical backlog. State and
review packets are under `.desloppify/`, which is local and gitignored. Review
state has no whole-source-file exclusions. Security suppressions are limited to
detector+file prefixes and were added with `desloppify suppress --attest` after
checking the call sites: malformed JSON is caught or handled at the adapter
boundary; the token flagged by name is generated from `randomBytes`; the
server-config log finding is a fixed warning string and does not interpolate a
secret. Do not add blanket exclusions to make scores look better; revisit each
suppression with source evidence before changing it. Pillow was added to the
local Desloppify tool environment so scorecard generation works. Subjective
reviews still require a configured, authenticated runner.

## Ruff

The Python SDK has a focused Ruff check. Install the verified CLI and run it
with:

```sh
uv tool install 'ruff==0.16.10'
pnpm lint:python
```

`PYI034` is ignored only in `packages/longmemory-py/pyproject.toml`: adopting
the suggested `typing.Self` would violate the SDK's Python 3.9 compatibility or
require a new runtime dependency, contrary to its zero-dependency contract.

## SonarQube Cloud (primary)

The repository is linked to SonarCloud project `lucivskvn_OpenMemory-OSS` in
organization `esbpcs` (`.sonar-config.json`, committed). The `sonar` CLI
(v1.13.1) is authenticated through its keychain at
`~/.sonar/sonarqube-cli/keychain.json`; tokens are never committed or echoed.

`sonar-project.properties` targets the cloud project and includes the active
source trees for the core, dashboard, extension, integrations, Python SDK,
tools, and benchmarks. It classifies test files separately and excludes
generated code plus benchmark data/runs.

Cloud analysis flows two ways:

- **Automatic Analysis** — the project uses SonarCloud Automatic Analysis,
  which scans `main` on every push to GitHub. Manual scanner runs are refused
  while it is enabled (`EXECUTION FAILURE` exit 3 with "running manual
  analysis while Automatic Analysis is enabled"). **Decision (2026-12-05):
  Automatic Analysis is kept** — cloud coverage comes from pushes to `main`,
  and local Semgrep/Desloppify/Ruff are the pre-push gates. Cloud issues are
  reconciled from the existing analysis data (991 open issues as of
  2026-12-02) via `sonar list issues` or the sonarqube MCP.
- **Scanner-based analysis** — `pnpm scan:sonar` uploads a full scan of the
  current branch (`sonar.branch.name` is set automatically for non-`main`
  branches) using the official scanner image and the keychain token. This
  requires disabling Automatic Analysis first in the SonarCloud UI:
  project → Administration → Analysis Method. The switch is reversible there;
  it becomes relevant if branch-level cloud analysis or CI quality gates are
  wanted later.

Useful read-only cloud commands that work regardless of analysis mode:

```sh
sonar list issues            # cloud issues for the linked project
sonar quality-gate status    # quality gate for the linked project
```

Local-only checks that never upload anything:

```sh
pnpm scan:secrets    # repo-wide hardcoded-secret scan (all trees verified clean)
```

`sonar analyze dependency-risks` requires a SonarQube plan with Software
Composition Analysis and is unavailable on the free tier; use
`pnpm audit --prod --audit-level=high` instead.

## SonarQube Community Build (optional local server)

The scanner is also available as the official Docker image (CLI verified
locally as version 8.5.0.16571). SonarQube Server is not running by default.

The current WSL host has limited free memory. SonarQube Community Build
guidance calls for 4 GB RAM to start a small-scale instance; do not start the
server until the host has that headroom. `vm.max_map_count` is currently
`1048576` (the documented minimum is `524288`). Starting a server can consume
several GB and persist index data, so this is intentionally opt-in. See the
[official host requirements](https://docs.sonarsource.com/sonarqube-community-build/server-installation/server-host-requirements)
and [Linux prerequisites](https://docs.sonarsource.com/sonarqube-community-build/server-installation/pre-installation/linux).

When system prerequisites are satisfied, start the isolated local instance:

```sh
pnpm sonar:start
```

Wait for `http://127.0.0.1:9000/api/system/status` to report `UP`, complete
first-login setup, and create a project analysis token in the UI. Export it as
`SONAR_TOKEN` for the scan (or store it in the CLI keychain). Scan the local
server with:

```sh
SONAR_LOCAL=1 SONAR_TOKEN=... pnpm scan:sonar
```

Note the cloud-oriented `sonar.organization` in `sonar-project.properties` is
ignored by SonarQube Server; the local server is a sandbox, not the system of
record.

The default credentials must be changed on first login. Bind the HTTP port to
loopback as shown; do not expose this local instance to an untrusted network.
The start script pins the locally verified SonarQube Community Build image and
sets memory, CPU, ulimit, loopback, and persistent-volume boundaries. It refuses
to start unless RAM and kernel prerequisites are satisfied. Stop it without
deleting persistent analysis data:

```sh
pnpm sonar:stop
```

The pinned image digests match the images pulled and verified in this
environment on 2026-12-04; update them deliberately when upgrading.

## CI gates (`.github/workflows/ci.yml`)

CI is split into single-purpose parallel jobs so feedback is bounded by the
slowest domain instead of the serial sum of every check:

| Job | Catches | Blocking level |
| --- | --- | --- |
| `static-analysis` | Local Semgrep baseline (`.semgrep/rules`) + Ruff on the Python SDK | All findings |
| `semgrep-registry` | Registry rulesets (`p/typescript`, `p/javascript`, `p/security-audit`) over `src apps integrations tools` — injection, crypto, correctness patterns beyond the baseline | All findings |
| `core` | Branding, release files, Python SDK contract, `tsc`, full test suite, recall check, build | Fail-fast per step |
| `integrations` | n8n/opencode integration checks + Claude plugin validation | Fail-fast per step |
| `bench` | Benchmark typecheck + smoke benchmark gate | Fail-fast per step |
| `dashboard` | Dashboard npm audit (moderate+) + production build | Moderate+ advisories |
| `extension` | VS Code extension checks + compile | Fail-fast per step |
| `audit` | Workspace production dependency audit — full report informational, **critical** advisories block | Critical only |

The `audit` job intentionally does not block on high/moderate advisories yet:
52 are already open in the backlog (mostly integration/build-tool transitive
paths). Blocking at critical catches new severe regressions without
deadlocking every PR on the pre-existing backlog — tighten the level as the
backlog is remediated. `semgrep-registry` omits the resource flags
(`--jobs`, `--max-memory`) that the local script uses for constrained hosts;
CI runners have enough memory for Semgrep's defaults.
