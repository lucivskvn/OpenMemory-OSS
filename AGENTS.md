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
- Ruff: `pnpm lint:python` checks the zero-dependency Python SDK; `PYI034` is locally ignored because Python 3.9 is supported.
- Desloppify: `pnpm scan:desloppify` (state in `.desloppify/`, config `config.json`); `desloppify next` work queue; `desloppify show --chronic`; subjective review needs an authenticated runner (`codex`/`opencode`/external).
- SonarQube: config in `sonar-project.properties`; `pnpm sonar:start`, `pnpm scan:sonar`, and `pnpm sonar:stop`. Resource requirements and local setup are documented in `docs/quality-scanners.md`; the start script refuses when memory/sysctl/ulimit prerequisites are not met.
- Audit: `pnpm audit --prod --audit-level=high`

## Conventions
- Banner header required at top of every `.ts` file (copy from a sibling, adjust `file:`/`usage:`)
- snake_case identifiers; `.js` import suffixes in source
- Tests live next to sources as `*.test.ts`; fixtures via `run_cli_app` + `--db :memory:` (isolated) or shared temp-file db
- Desloppify coverage detector maps tests→modules by static imports — command tests should statically import their handlers
- Commits are local-only on `next` (far ahead of origin/main); don't push unless asked
