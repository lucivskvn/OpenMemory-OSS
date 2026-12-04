# OpenMemory-OSS — Agent Cheatsheet

## Verify
- Tests: `pnpm test` (`tsx --test "src/**/*.test.ts"`, node:test + assert/strict)
- Typecheck: `pnpm exec tsc --noEmit` — must be clean
- Build: `pnpm build` (emits `dist/`, copies sqlite schema)

## Run locally
- Server: `node --env-file=.env dist/server/index.js` — **`--env-file` is required**; the process does not auto-load `.env`
- `.env` is gitignored; copy from `.env.example`. Local dev uses `LONGMEMORY_EMBEDDING_PROVIDER=synthetic`.
- API: `/v1/ingest` (`{text, source?}`), `/v1/recall` (`{text, mode}` — **not** `query`), `/v1/runtime` (requires `x-api-key` when `LONGMEMORY_API_KEY` is set)

## Scanners
- Semgrep: `pnpm scan:semgrep` (offline project baseline); `pnpm scan:semgrep:registry` (network-backed TypeScript/JavaScript/security rulesets). SARIF output is in ignored `reports/security/`.
- Secrets: `pnpm scan:secrets` (repo-wide, via SonarQube CLI; all trees clean as of 2026-12-05)
- Ruff: `pnpm lint:python` checks the zero-dependency Python SDK; `PYI034` is locally ignored because Python 3.9 is supported.
- Desloppify: `pnpm scan:desloppify` (state in `.desloppify/`, config `config.json`); `desloppify next` work queue; `desloppify show --chronic`; subjective review needs an authenticated runner (`codex`/`opencode`/external).
- SonarQube: bound to SonarCloud project `lucivskvn_OpenMemory-OSS` (org `esbpcs`, `.sonar-config.json`). Automatic Analysis covers `main` on push; manual scanner runs (`pnpm scan:sonar`) are refused while autoscan is on — toggling analysis mode is a UI-only project setting. Read cloud issues with `sonar list issues` / `sonar quality-gate status` or the sonarqube MCP. `sonar analyze secrets` is a local-only secrets scan. SCA/dependency-risks needs a paid plan — use `pnpm audit` instead. Optional local server: `pnpm sonar:start` / `SONAR_LOCAL=1 pnpm scan:sonar` / `pnpm sonar:stop` (see `docs/quality-scanners.md`).
- Audit: `pnpm audit --prod --audit-level=high`

## Conventions
- Banner header required at top of every `.ts` file (copy from a sibling, adjust `file:`/`usage:`)
- snake_case identifiers; `.js` import suffixes in source
- Tests live next to sources as `*.test.ts`; fixtures via `run_cli_app` + `--db :memory:` (isolated) or shared temp-file db
- Desloppify coverage detector maps tests→modules by static imports — command tests should statically import their handlers
- Commits are local-only on `next` (far ahead of origin/main); don't push unless asked
