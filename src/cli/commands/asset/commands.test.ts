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
*  file  : src/cli/commands/asset/commands.test.ts
*  usage  : end-to-end tests for the asset register/govern/list/loadout commands
*/

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { run_cli_app } from '../../cli_app.js';
import { asset_govern_command } from './govern.js';
import { asset_list_command } from './list.js';
import { asset_loadout_command } from './loadout.js';
import { asset_register_command } from './register.js';

const make_fixture = () => {
    const root = mkdtempSync(join(tmpdir(), 'longmemory-asset-cmd-'));
    return { root, db: join(root, 'project.db') };
};

const run = async (f: { root: string; db: string }, args: string[]) => {
    const output: string[] = [];
    const errors: string[] = [];
    const io = {
        stdout: (value: string) => output.push(value),
        stderr: (value: string) => errors.push(value),
        terminal: false,
    };
    try {
        const exit_code = await run_cli_app(['--cwd', f.root, '--db', f.db, '--json', ...args], { HOME: f.root, NO_COLOR: '1' }, io);
        return { exit_code, output: output.join('\n'), errors: errors.join('\n') };
    } finally {
        // the sqlite file is removed with the fixture root by the caller
    }
};

const with_fixture = async (fn: (f: { root: string; db: string }) => Promise<void>) => {
    const f = make_fixture();
    try { await fn(f); } finally { rmSync(f.root, { recursive: true, force: true }); }
};

const json_of = (result: { output: string; errors: string }) => JSON.parse(result.output.trim() || result.errors.trim());

test('asset command modules export cli_command handlers', () => {
    for (const command of [asset_register_command, asset_govern_command, asset_list_command, asset_loadout_command]) {
        assert.equal(typeof command, 'function');
    }
});

const REGISTER_ARGS = [
    'asset', 'register',
    '--type', 'skill',
    '--name', 'deploy-runbook',
    '--description', 'How to ship a release',
    '--source-type', 'docs',
    '--content-ref', 'docs/deploy.md',
];

test('asset register requires name, description, source type, and content ref', async () => {
    await with_fixture(async (f) => {
        const bare = await run(f, ['asset', 'register']);
        assert.notEqual(bare.exit_code, 0);
        assert.match(bare.errors + bare.output, /asset name|required/);

        const partial = await run(f, ['asset', 'register', '--name', 'x']);
        assert.notEqual(partial.exit_code, 0);
    });
});

test('asset register stores an asset that list, govern, and loadout can see', async () => {
    await with_fixture(async (f) => {
        const registered = await run(f, REGISTER_ARGS);
        assert.equal(registered.exit_code, 0, registered.errors);
        const asset = (json_of(registered) as { asset?: { asset_id?: string; status?: string; version?: number } }).asset;
        assert.ok(asset?.asset_id);
        assert.equal(asset?.status, 'draft');

        const listed = await run(f, ['asset', 'list']);
        assert.equal(listed.exit_code, 0, listed.errors);
        const list_body = json_of(listed) as { count?: number; assets?: Array<{ name?: string }> };
        assert.equal(list_body.count, 1);
        assert.equal(list_body.assets?.[0]?.name, 'deploy-runbook');

        const governed = await run(f, ['asset', 'govern', asset!.asset_id!, '--status', 'approved', '--visibility', 'project']);
        assert.equal(governed.exit_code, 0, governed.errors);
        const governed_asset = (json_of(governed) as { asset?: { status?: string; visibility?: string; version?: number } }).asset;
        assert.equal(governed_asset?.status, 'approved');
        assert.equal(governed_asset?.visibility, 'project');
        assert.ok((governed_asset?.version ?? 0) > (asset?.version ?? 0), 'govern bumps the version');

        const loadout = await run(f, ['asset', 'loadout', 'deploy the service']);
        assert.equal(loadout.exit_code, 0, loadout.errors);
        const loadout_body = json_of(loadout) as { selected?: unknown[] };
        assert.ok(Array.isArray(loadout_body.selected));
    });
});

test('asset list reports an empty catalog and govern rejects a missing asset id', async () => {
    await with_fixture(async (f) => {
        const empty = await run(f, ['asset', 'list']);
        assert.equal(empty.exit_code, 0, empty.errors);
        assert.equal((json_of(empty) as { count?: number }).count, 0);

        const missing_govern = await run(f, ['asset', 'govern']);
        assert.notEqual(missing_govern.exit_code, 0);
        assert.match(missing_govern.errors + missing_govern.output, /asset id/);
    });
});

test('asset register merges --input-json with flag overrides', async () => {
    await with_fixture(async (f) => {
        const input = JSON.stringify({
            type: 'skill', name: 'json-skill', description: 'from json',
            source_type: 'repo', content_ref: 'skills/json.md', status: 'candidate',
        });
        const result = await run(f, ['asset', 'register', '--input-json', input, '--status', 'approved']);
        assert.equal(result.exit_code, 0, result.errors);
        const asset = (json_of(result) as { asset?: { name?: string; status?: string } }).asset;
        assert.equal(asset?.name, 'json-skill');
        assert.equal(asset?.status, 'approved', 'flag overrides the JSON status');
    });
});
