/*
*      __                      __  ___
*     / /   ____  ____  ____ _/  |/  /__  ____ ___  ____  _______  __
*    / /   / __ `/ __ `/ __ `/ /|_/ / _ / __ `__ / __ / ___/ / / /
*   / /___/ /_/ / / / / /_/ / /  / /  __/ / / / / / /_/ / /  / /_/ /
*  /_____/\____/_/ /_/\__, /_/  /_/\___/_/ /_/ /_/ /____/_/   \__, /
*                     /____/                                 /____/
*
*  cavira oss (c) 2026  -  nullure (c) 2026
*  ----------------------------------------------------------
*  file  : src/cli/commands/memory/commands.test.ts
*  usage : end-to-end tests for the ingest/recall/list command layer
*/

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { run_cli_app } from '../../cli_app.js';

const run = async (args: string[]) => {
    const home = mkdtempSync(join(tmpdir(), 'longmemory-cmd-'));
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

const json_of = (result: { output: string; errors: string }) => {
    const text = result.output.trim() || result.errors.trim();
    try { return JSON.parse(text); } catch { return text; }
};

test('ingest requires memory text and rejects malformed metadata-json', async () => {
    const missing = await run(['ingest']);
    assert.notEqual(missing.exit_code, 0);
    assert.match(missing.errors + missing.output, /text is required|validation_error/);

    const bad_meta = await run(['ingest', 'hello', '--metadata-json', '[1,2]']);
    assert.notEqual(bad_meta.exit_code, 0);
    assert.match(bad_meta.errors + bad_meta.output, /metadata-json/);
});

test('ingest dry-run previews without writing and a real ingest returns a memory id', async () => {
    const dry = await run(['ingest', 'deploy window opens tuesday', '--dry-run']);
    assert.equal(dry.exit_code, 0, dry.errors);
    const preview = json_of(dry) as { ok?: boolean; dry_run?: boolean };
    assert.equal(preview.ok, true);
    assert.equal(preview.dry_run, true);

    const written = await run(['ingest', 'deploy window opens tuesday', '--type', 'manual_fact', '--source', 'test']);
    assert.equal(written.exit_code, 0, written.errors);
    const body = json_of(written) as { ok?: boolean; memory_id?: string };
    assert.equal(body.ok, true);
    assert.ok(body.memory_id, 'ingest must return the stored memory id');
});

test('recall validates query, mode, k, and flag combinations', async () => {
    const missing_query = await run(['recall', '--mode', 'strict']);
    assert.notEqual(missing_query.exit_code, 0);

    const missing_mode = await run(['recall', 'anything']);
    assert.notEqual(missing_mode.exit_code, 0);
    assert.match(missing_mode.errors + missing_mode.output, /--mode is required/);

    const bad_mode = await run(['recall', 'anything', '--mode', 'bogus']);
    assert.notEqual(bad_mode.exit_code, 0);

    const brief_vectors = await run(['recall', 'anything', '--mode', 'strict', '--brief', '--include-vectors']);
    assert.notEqual(brief_vectors.exit_code, 0);
    assert.match(brief_vectors.errors + brief_vectors.output, /cannot be combined/);

    const bad_k = await run(['recall', 'anything', '--mode', 'strict', '--k', '0']);
    assert.notEqual(bad_k.exit_code, 0);
    assert.match(bad_k.errors + bad_k.output, /--k must be an integer/);
});

test('recall on an empty store returns ok with no hits', async () => {
    const result = await run(['recall', 'deploy window', '--mode', 'associative', '--brief']);
    assert.equal(result.exit_code, 0, result.errors);
    const body = json_of(result) as { ok?: boolean; hits?: unknown[] };
    assert.equal(body.ok, true);
    assert.deepEqual(body.hits, []);
});

test('memory list validates filters and returns an empty listing on a fresh store', async () => {
    const bad_status = await run(['memory', 'list', '--status', 'bogus']);
    assert.notEqual(bad_status.exit_code, 0);
    assert.match(bad_status.errors + bad_status.output, /--status must be one of/);

    const bad_limit = await run(['memory', 'list', '--limit', '0']);
    assert.notEqual(bad_limit.exit_code, 0);

    const listed = await run(['memory', 'list']);
    assert.equal(listed.exit_code, 0, listed.errors);
    const body = json_of(listed) as { ok?: boolean; count?: number; memories?: unknown[] };
    assert.equal(body.ok, true);
    assert.equal(body.count, 0);
});
