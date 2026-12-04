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

## SonarQube Community Build

`sonar-project.properties` includes the active source trees for the core,
dashboard, extension, integrations, Python SDK, tools, and benchmarks. It
classifies test files separately and excludes generated code plus benchmark
data/runs. The
SonarQube scanner is available as the official Docker image; its CLI was
verified locally as version 8.5.0.16571. SonarQube Server is not running by
default.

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
first-login setup, and create a project analysis token in the UI. Do not commit
the token. Run the scanner; it prompts for the token without echoing it or
placing it in shell history. Docker host networking makes loopback reachable
on Linux:

```sh
pnpm scan:sonar
```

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
