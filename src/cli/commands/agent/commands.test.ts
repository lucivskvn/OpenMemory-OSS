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
*  file  : src/cli/commands/agent/commands.test.ts
*  usage  : end-to-end tests for the agent context/preflight/manifest/remember-failure commands
*/

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { run_cli_app } from '../../cli_app.js';
import { agent_context_command } from './context.js';
import { agent_manifest_command } from './manifest.js';
import { agent_preflight_command } from './preflight.js';
import { agent_remember_failure_command } from './remember_failure.js';

const run = async (args: string[]) => {
    const home = mkdtempSync(join(tmpdir(), 'longmemory-agent-cmd-'));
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

test('agent command modules export cli_command handlers', () => {
    for (const command of [agent_context_command, agent_manifest_command, agent_preflight_command, agent_remember_failure_command]) {
        assert.equal(typeof command, 'function');
    }
});

test('agent context returns the agent-context schema for a positional task', async () => {
    const result = await run(['agent', 'context', 'fix the flaky test', '--json']);
    assert.equal(result.exit_code, 0, result.errors);
    const body = json_of(result) as { ok?: boolean; schema?: string; task?: string; decisions?: unknown[] };
    assert.equal(body.ok, true);
    assert.equal(body.schema, 'longmemory.agent-context.v1');
    assert.equal(body.task, 'fix the flaky test');
    assert.ok(Array.isArray(body.decisions));
});

test('agent context defaults the task and honors --task', async () => {
    const fallback = await run(['agent', 'context', '--json']);
    assert.equal(fallback.exit_code, 0, fallback.errors);
    assert.equal((json_of(fallback) as { task?: string }).task, 'current work');

    const flagged = await run(['agent', 'context', '--task', 'audit auth', '--json']);
    assert.equal((json_of(flagged) as { task?: string }).task, 'audit auth');
});

test('agent preflight requires a task and returns the preflight schema', async () => {
    const missing = await run(['agent', 'preflight']);
    assert.notEqual(missing.exit_code, 0);
    assert.match(missing.errors + missing.output, /task/);

    const result = await run(['agent', 'preflight', 'ship v2', '--json']);
    assert.equal(result.exit_code, 0, result.errors);
    const body = json_of(result) as { ok?: boolean; schema?: string; task?: string; conflicts?: unknown[] };
    assert.equal(body.ok, true);
    assert.equal(body.schema, 'longmemory.agent-preflight.v1');
    assert.equal(body.task, 'ship v2');
});

test('agent remember-failure requires every documented flag', async () => {
    const missing = await run(['agent', 'remember-failure', '--task', 't', '--error', 'e']);
    assert.notEqual(missing.exit_code, 0);
    assert.match(missing.errors + missing.output, /attempted-fix|why-failed|next-suggestion/);
});

test('agent remember-failure dry-run previews and a real run stores a failure memory', async () => {
    const args = [
        'agent', 'remember-failure',
        '--task', 'migrate db', '--error', 'deadlock on users',
        '--attempted-fix', 'retry loop', '--why-failed', 'lock ordering',
        '--files', 'a.ts,b.ts', '--next-suggestion', 'order locks by id',
    ];
    const dry = await run([...args, '--dry-run', '--json']);
    assert.equal(dry.exit_code, 0, dry.errors);
    const preview = json_of(dry) as { ok?: boolean; dry_run?: boolean; memory_id?: unknown };
    assert.equal(preview.dry_run, true);
    assert.equal(preview.memory_id, undefined);

    const real = await run([...args, '--json']);
    assert.equal(real.exit_code, 0, real.errors);
    const body = json_of(real) as { ok?: boolean; memory_id?: string; files?: string[] };
    assert.equal(body.ok, true);
    assert.ok(body.memory_id);
    assert.deepEqual(body.files, ['a.ts', 'b.ts']);
});

test('agent manifest requires an agent id and builds a manifest for a known agent', async () => {
    const missing = await run(['agent', 'manifest']);
    assert.notEqual(missing.exit_code, 0);
    assert.match(missing.errors + missing.output, /agent id/);

    const result = await run(['agent', 'manifest', 'coder', '--query', 'current work', '--json']);
    assert.equal(result.exit_code, 0, result.errors);
    const body = json_of(result) as { ok?: boolean; manifest?: { agent?: { id?: string }; version?: string } };
    assert.equal(body.ok, true);
    assert.ok(body.manifest?.agent);
});
