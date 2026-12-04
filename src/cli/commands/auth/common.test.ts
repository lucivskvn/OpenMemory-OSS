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
*  file  : src/cli/commands/auth/common.test.ts
*  usage  : verifies token file permissions and legacy world detection
*/

import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createMemory } from '../../../core/create_memory.js';
import { memory_has_worlds, write_token_file } from './common.js';

test('write_token_file creates parent dirs and enforces 0600 even on rewrite', () => {
    const root = mkdtempSync(join(tmpdir(), 'longmemory-auth-common-'));
    try {
        const nested = join(root, 'deep', 'dir', 'token');
        const written = write_token_file(nested, 'secret-token');
        assert.equal(readFileSync(written, 'utf8'), 'secret-token\n');
        assert.equal(statSync(written).mode & 0o777, 0o600);

        // Rewriting an existing looser file must tighten the mode again.
        writeFileSync(written, 'old', { mode: 0o644 });
        write_token_file(written, 'new-token');
        assert.equal(statSync(written).mode & 0o777, 0o600);
        assert.equal(readFileSync(written, 'utf8'), 'new-token\n');
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('memory_has_worlds is false only when no store file exists', async () => {
    const root = mkdtempSync(join(tmpdir(), 'longmemory-auth-worlds-'));
    try {
        assert.equal(await memory_has_worlds(':memory:'), false);
        assert.equal(await memory_has_worlds(join(root, 'missing.db')), false);
        // Opening a store scaffolds a root world even without ingests, so any
        // initialized legacy database counts as pre-existing data.
        const empty = join(root, 'empty.db');
        const memory = createMemory({ store: 'sqlite', db_path: empty, tenant_id: 'default', user_id: 'default' });
        await memory.close();
        assert.equal(await memory_has_worlds(empty), true);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});
