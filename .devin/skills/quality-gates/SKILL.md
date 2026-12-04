---
name: quality-gates
description: Run and interpret this repository's static analysis and verification gates — Semgrep, Ruff, Desloppify, SonarQube Cloud, secrets scan, tests, and typecheck. Use when auditing code quality, reconciling scanner findings, verifying changes before commit, or investigating why a gate fails.
---

# Quality gates

Verification order (cheapest first). All must exit 0 before committing:

1. `pnpm exec tsc --noEmit` — typecheck
2. `pnpm test` — 629+ tests via tsx/node:test
3. `pnpm scan:semgrep` — offline baseline (4 hardening rules)
4. `pnpm lint:python` — Ruff on the zero-dependency Python SDK
5. `pnpm scan:semgrep:registry` — full registry rulesets (network, ~7 min, SARIF in `reports/security/`)
6. `pnpm scan:secrets` — repo-wide hardcoded-secret scan via the SonarQube CLI (requires `sonar` CLI + keychain)
7. `pnpm scan:desloppify` — mechanical backlog refresh; state is local-only in `.desloppify/`
8. `git diff --check` — whitespace

## SonarQube Cloud

- Bound project: `lucivskvn_OpenMemory-OSS` (org `esbpcs`), see `.sonar-config.json`.
- **Automatic Analysis is intentionally kept** (decision 2026-12-05): cloud scans happen on pushes to `main` only; manual scanner runs are refused while autoscan is enabled.
- Read issues: `sonar list issues --statuses OPEN` or the `sonarqube` MCP tools (`search_sonar_issues_in_projects`, `get_project_quality_gate_status`).
- Branch scanning (`pnpm scan:sonar`) only becomes available if autoscan is disabled in the SonarCloud UI — do not attempt it expecting success; it fails fast with exit 3 at the autoscan gate.
- SCA (`sonar analyze dependency-risks`) needs a paid plan; use `pnpm audit --prod --audit-level=high` for dependency advisories.

## Interpreting results

- Semgrep findings are authoritative unless a call site demonstrably neutralizes them; false positives get an inline `// nosemgrep: <rule-id> — <justification>` comment on the line directly above the finding (multi-line comment blocks are NOT honored — the directive must be the immediately preceding line).
- Desloppify suppressions must be narrow (`security::<file>::security::<rule>` detector+file prefixes) and added only via `desloppify suppress --attest` after reading the call site. Never re-add whole-file exclusions.
- SonarQube Cloud issues use `typescript:S<rule>` identifiers; severity order BLOCKER > HIGH > MEDIUM > LOW > INFO. The quality gate tracks *new code* ratings — fixing issues in files touched by a branch is what moves it.
- The `PYI034` Ruff ignore in `packages/longmemory-py` is deliberate (Python 3.9 compat); do not "fix" it by adding `typing_extensions`.

## Auth/tool prerequisites

- semgrep 1.181.0, ruff 0.16.10, desloppify 1.0 (+pillow 13.0.0) via `uv tool install` — see `docs/quality-scanners.md`
- `sonar` CLI v1.13.1 authenticated via `~/.sonar/sonarqube-cli/keychain.json`
- Desloppify subjective review requires an authenticated runner (codex/opencode/rovodev) — currently none; do not burn time retrying without credentials.

## Conventions when fixing findings

- Banner header required atop every `.ts` file; snake_case; `.js` import suffixes.
- Regression test required for every high-severity fix; tests live as sibling `*.test.ts` using `run_cli_app` + `--db :memory:`.
- Commits stay local on `next`; never push unless asked.
