# Semgrep configuration

Local rules live in `rules/`. The repeatable project commands are:

```sh
pnpm scan:semgrep
pnpm scan:semgrep:registry
```

The first uses this small offline baseline; the second downloads Semgrep
registry rules for TypeScript, JavaScript, and security auditing. Both
write SARIF reports under the ignored `reports/security/` directory and fail
the command when findings are present. `.semgrepignore` excludes generated
output, dependencies, and desloppify state.
