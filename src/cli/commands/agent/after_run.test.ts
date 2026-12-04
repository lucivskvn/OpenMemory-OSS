/*
*      __                      __  ___
*     / /   ____  ____  ____ _/  |/  /__  ____ ___  ____  _______  __
*    / /   / __ `/ __ `/ __ `/ /|_/ / _ / __ `__ / __ / ___/ / / /
*   / /___/ /_/ / / / / /_/ / /  / /  __/ / / / / / /_/ / /  / /_/ /
*  /_____/\____/_/ /_/\__, /_/  /_/\___/_/ /_/ /_/\____/_/   \__, /
*                      /____/                                 /____/
*
*  cavira oss (c) 2026  -  nullure (c) 2026
*  ----------------------------------------------------------
*  file  : src/cli/commands/agent/after_run.test.ts
*  usage  : end-to-end tests for the agent after-run command
*/

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { run_cli_app } from '../../cli_app.js';

const run = async (args: string[]) => {
    const home = mkdtempSync(join(tmpdir(), 'longmemory-after-run-'));
    const output: string[] = [];
    const errors: string[] = [];
    const io = {
        stdout: (value: string) => output.push(value),
        stderr: (value: string) => errors.push(value),
        terminal: false,
    };
    try {
        const exit_code = await run_cli_app([...args, '--db', ':memory:'], { HOME: home, NO_COLOR: '1' }, io);
        return { exit_code, output: output.join('\n'), errors: errors.join('\n') };
    } finally {
        rmSync(home, { recursive: true, force: true });
    }
};

const json_of = (result: { output: string; errors: string }) => JSON.parse(result.output.trim() || result.errors.trim());

test('agent after-run requires --summary', async () => {
    const missing = await run(['agent', 'after-run']);
    assert.notEqual(missing.exit_code, 0);
    assert.match(missing.errors + missing.output, /summary/);
});

test('agent after-run dry-run previews without writing memories', async () => {
    const dry = await run(['agent', 'after-run', '--summary', 'did work', '--dry-run', '--json']);
    assert.equal(dry.exit_code, 0, dry.errors);
    const body = json_of(dry) as { ok?: boolean; dry_run?: boolean; memory_ids?: unknown };
    assert.equal(body.ok, true);
    assert.equal(body.dry_run, true);
    assert.equal(body.memory_ids, undefined);
});

test('agent after-run ingests the agent state and one memory per decision', async () => {
    const result = await run([
        'agent', 'after-run',
        '--summary', 'shipped the fix',
        '--files', 'a.ts,b.ts',
        '--commands', 'pnpm test',
        '--tests', 'all pass',
        '--errors', 'none',
        '--decisions', 'kept sqlite,dropped redis',
        '--next-steps', 'deploy',
        '--json',
    ]);
    assert.equal(result.exit_code, 0, result.errors);
    const body = json_of(result) as {
        ok?: boolean;
        memory_ids?: string[];
        errors_seen?: string[];
        files_touched?: string[];
        decisions_made?: string[];
    };
    assert.equal(body.ok, true);
    assert.deepEqual(body.errors_seen, [], '"none" is filtered out of errors_seen');
    assert.deepEqual(body.files_touched, ['a.ts', 'b.ts']);
    assert.equal(body.memory_ids?.length, 3, 'one agent_state plus one per decision');
    assert.ok(body.memory_ids?.some((id) => id.includes('agent_state')));
    assert.equal(body.memory_ids?.filter((id) => id.includes('decision')).length, 2);
});
