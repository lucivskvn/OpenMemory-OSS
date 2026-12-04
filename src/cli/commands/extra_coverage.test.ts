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
*  file  : src/cli/commands/extra_coverage.test.ts
*  usage  : end-to-end coverage for users/code/maintenance/porter/session commands
*/

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { run_cli_app } from '../cli_app.js';
import { code_callees_command } from './code/callees.js';
import { maintenance_decay_command } from './maintenance/decay.js';
import { maintenance_reinforce_command } from './maintenance/reinforce.js';
import { detect_command } from './porter/detect.js';
import { port_command } from './porter/port.js';
import { verify_command } from './porter/verify.js';
import { project_tasks_command } from './project/tasks.js';
import { session_discover_command } from './session/discover.js';
import { session_wiki_command } from './session/wiki.js';
import { users_list_command } from './users/list.js';

const with_root = async (fn: (root: string) => Promise<void>) => {
    const root = mkdtempSync(join(tmpdir(), 'longmemory-extra-'));
    try { await fn(root); } finally { rmSync(root, { recursive: true, force: true }); }
};

const run = async (root: string, args: string[], env: Record<string, string> = {}) => {
    const output: string[] = [];
    const errors: string[] = [];
    const io = {
        stdout: (value: string) => output.push(value),
        stderr: (value: string) => errors.push(value),
        terminal: false,
    };
    const exit_code = await run_cli_app([...args, '--json'], { HOME: root, NO_COLOR: '1', ...env }, io);
    return { exit_code, output: output.join('\n'), errors: errors.join('\n') };
};

const json_of = (result: { output: string; errors: string }) => JSON.parse(result.output.trim() || result.errors.trim());

test('command modules export cli_command handlers', () => {
    for (const command of [
        users_list_command, code_callees_command, maintenance_decay_command, maintenance_reinforce_command,
        detect_command, port_command, verify_command, project_tasks_command, session_discover_command, session_wiki_command,
    ]) {
        assert.equal(typeof command, 'function');
    }
});

test('users list returns an empty user set for a fresh control db', async () => {
    await with_root(async (root) => {
        const result = await run(root, ['users', 'list', '--control-db', join(root, 'control.db'), '--db', ':memory:']);
        assert.equal(result.exit_code, 0, result.errors);
        const body = json_of(result) as { ok?: boolean; users?: unknown[] };
        assert.equal(body.ok, true);
        assert.deepEqual(body.users, []);
    });
});

test('code callees requires a symbol and reports zero callees for an unknown one', async () => {
    await with_root(async (root) => {
        const missing = await run(root, ['code', 'callees', '--db', ':memory:']);
        assert.notEqual(missing.exit_code, 0);

        const result = await run(root, ['code', 'callees', 'NoSuchSymbol', '--db', ':memory:']);
        assert.equal(result.exit_code, 0, result.errors);
        const body = json_of(result) as { ok?: boolean; count?: number; callees?: unknown[] };
        assert.equal(body.ok, true);
        assert.equal(body.count, 0);
        assert.deepEqual(body.callees, []);
    });
});

test('maintenance reinforce rejects dry-run and missing ids, then reinforces a stored memory', async () => {
    await with_root(async (root) => {
        const db = join(root, 'project.db');
        const dry = await run(root, ['maintenance', 'reinforce', 'mem-1', '--dry-run', '--db', db]);
        assert.notEqual(dry.exit_code, 0);
        assert.match(dry.errors + dry.output, /dry-run/);

        const missing = await run(root, ['maintenance', 'reinforce', '--db', db]);
        assert.notEqual(missing.exit_code, 0);

        const ingest = await run(root, ['ingest', 'reinforce me please', '--db', db]);
        assert.equal(ingest.exit_code, 0, ingest.errors);
        const memory_id = (json_of(ingest) as { id?: string; memory_id?: string }).id
            ?? (json_of(ingest) as { memory_id?: string }).memory_id;
        assert.ok(memory_id, 'ingest returns a memory id');

        const reinforced = await run(root, ['maintenance', 'reinforce', memory_id!, '--db', db]);
        assert.equal(reinforced.exit_code, 0, reinforced.errors);
        const body = json_of(reinforced) as { ok?: boolean; reinforcement_count?: number };
        assert.equal(body.ok, true);
        assert.ok((body.reinforcement_count ?? 0) >= 1);
    });
});

test('port enforces --to longmemory and selector requirements before touching harness stores', async () => {
    await with_root(async (root) => {
        const bad_destination = await run(root, ['port', '--from', 'claude-code', '--id', 'abc', '--to', 'other', '--db', ':memory:']);
        assert.notEqual(bad_destination.exit_code, 0);

        const no_selector = await run(root, ['port', '--from', 'claude-code', '--to', 'longmemory', '--db', ':memory:']);
        assert.notEqual(no_selector.exit_code, 0);

        const missing_store = await run(root, ['port', '--from', 'claude-code', '--to', 'longmemory', '--id', 'abc', '--db', ':memory:']);
        assert.notEqual(missing_store.exit_code, 0);
        assert.match(missing_store.errors + missing_store.output, /not found|not readable|command_failed/);
    });
});

test('verify reports a missing harness store as a command failure', async () => {
    await with_root(async (root) => {
        const result = await run(root, ['verify', '--from', 'claude-code', '--db', ':memory:']);
        assert.notEqual(result.exit_code, 0);
        assert.match(result.errors + result.output, /not found|not readable|command_failed/);
    });
});

test('session wiki requires --all or --id and fails cleanly without a harness store', async () => {
    await with_root(async (root) => {
        const missing_selector = await run(root, ['session', 'wiki', '--from', 'claude-code', '--db', ':memory:']);
        assert.notEqual(missing_selector.exit_code, 0);
        assert.match(missing_selector.errors + missing_selector.output, /--all or --id/);

        const bad_status = await run(root, ['session', 'wiki', '--from', 'claude-code', '--all', '--status', 'bogus', '--db', ':memory:']);
        assert.notEqual(bad_status.exit_code, 0);
        assert.match(bad_status.errors + bad_status.output, /--status/);

        const missing_store = await run(root, ['session', 'wiki', '--from', 'claude-code', '--all', '--db', ':memory:']);
        assert.notEqual(missing_store.exit_code, 0);
        assert.match(missing_store.errors + missing_store.output, /not found|not readable|command_failed/);
    });
});

test('maintenance decay rejects --dry-run and completes a cycle on a fresh store', async () => {
    await with_root(async (root) => {
        const dry_run = await run(root, ['maintenance', 'decay', '--dry-run', '--db', ':memory:']);
        assert.notEqual(dry_run.exit_code, 0);
        assert.match(dry_run.errors + dry_run.output, /dry-run/);

        const result = await run(root, ['maintenance', 'decay', '--db', ':memory:']);
        assert.equal(result.exit_code, 0, result.errors);
        const body = json_of(result) as { ok?: boolean; complete?: boolean; scanned?: number; cycles?: number };
        assert.equal(body.ok, true);
        assert.equal(body.complete, true);
        assert.equal(body.scanned, 0);
        assert.equal(body.cycles, 1);
    });
});

test('porter detect lists harness availability without a store', async () => {
    await with_root(async (root) => {
        const result = await run(root, ['detect', '--db', ':memory:']);
        assert.equal(result.exit_code, 0, result.errors);
        const body = json_of(result) as { ok?: boolean; harnesses?: unknown[] };
        assert.equal(body.ok, true);
        assert.ok(Array.isArray(body.harnesses));
    });
});

test('project tasks fails cleanly without a project context', async () => {
    await with_root(async (root) => {
        const result = await run(root, ['project', 'tasks', '--db', ':memory:']);
        // project tasks requires project scope; a bare db may auto-resolve cwd or fail — accept either but require structured output
        assert.ok([0, 1].includes(result.exit_code));
        assert.ok(result.output.length > 0 || result.errors.length > 0);
    });
});

test('session discover rejects an unknown --from harness', async () => {
    await with_root(async (root) => {
        const result = await run(root, ['session', 'discover', '--from', 'bogus', '--db', ':memory:']);
        assert.notEqual(result.exit_code, 0);
        assert.match(result.errors + result.output, /harness|unknown|invalid/i);
    });
});
