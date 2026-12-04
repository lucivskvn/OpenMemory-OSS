#!/usr/bin/env node

import { mkdirSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const mode = process.argv[2];
if (!['local', 'registry'].includes(mode)) {
    console.error('Usage: node tools/scan-semgrep.mjs <local|registry>');
    process.exit(2);
}

const output_dir = 'reports/security';
mkdirSync(output_dir, { recursive: true });
const targets = ['src', 'apps', 'integrations', 'tools'].filter(existsSync);
const rules = mode === 'local'
    ? ['--config', '.semgrep/rules']
    : ['--config', 'p/typescript', '--config', 'p/javascript', '--config', 'p/security-audit'];
const output = `${output_dir}/semgrep-${mode}.sarif`;
const result = spawnSync('semgrep', [
    'scan',
    ...rules,
    '--metrics=off',
    '--jobs', '2',
    '--max-memory', '768',
    '--timeout', '10',
    '--timeout-threshold', '3',
    '--error',
    '--sarif',
    '--output', output,
    ...targets,
], { stdio: 'inherit', shell: process.platform === 'win32' });

if (result.error) {
    console.error(`Failed to launch Semgrep: ${result.error.message}`);
    process.exit(2);
}
process.exit(result.status ?? 2);
