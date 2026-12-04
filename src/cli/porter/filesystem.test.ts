/*
*      __                      __  ___
*     / /   ____  ____  ____ _/  |/  /__  ____ ___  ____  _______  __
*    / /   / __ `/ __ `/ __ `/ /|_/ / _ / __ `__ / __ / ___/ / / /
*   / /___/ /_/ / / / / /_/ / /  / /  __/ / / / / / /_/ / /  / /_/ /
*  /_____/\____/_/ /_/\__, /_/  /_/\___/_/ /_/ /_/ /____/_/   \__, /
*                      /____/                                 /____/
*
*  cavira oss (c) 2026  -  nullure (c) 2026
*  ----------------------------------------------------------
*  file  : src/cli/porter/filesystem.test.ts
*  usage  : verifies filesystem predicates, recursive walk, and PATH lookup
*/

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { command_on_path, is_directory, is_file, is_readable, walk_files } from './filesystem.js';

const with_temp_fixture = (fn: (root: string) => void) => {
    const root = mkdtempSync(join(tmpdir(), 'longmemory-porter-'));
    try { fn(root); } finally { rmSync(root, { recursive: true, force: true }); }
};

test('is_directory and is_file classify paths and fail closed', () => {
    with_temp_fixture((root) => {
        mkdirSync(join(root, 'dir'));
        writeFileSync(join(root, 'file.txt'), 'x');
        assert.equal(is_directory(join(root, 'dir')), true);
        assert.equal(is_directory(join(root, 'file.txt')), false);
        assert.equal(is_file(join(root, 'file.txt')), true);
        assert.equal(is_file(join(root, 'missing')), false);
        assert.equal(is_directory(join(root, 'missing')), false);
    });
});

test('is_readable reports access and fails closed on missing paths', () => {
    with_temp_fixture((root) => {
        const file = join(root, 'file.txt');
        writeFileSync(file, 'x');
        assert.equal(is_readable(file), true);
        assert.equal(is_readable(join(root, 'missing')), false);
    });
});

test('walk_files recurses, applies the accept filter, and sorts results', () => {
    with_temp_fixture((root) => {
        mkdirSync(join(root, 'a', 'b'), { recursive: true });
        mkdirSync(join(root, 'empty'));
        writeFileSync(join(root, 'b.txt'), 'x');
        writeFileSync(join(root, 'a', 'c.md'), 'x');
        writeFileSync(join(root, 'a', 'b', 'd.txt'), 'x');
        writeFileSync(join(root, 'a', 'skip.bin'), 'x');

        const all = walk_files(root, () => true);
        assert.equal(all.length, 4);
        assert.deepEqual(all, [...all].sort(), 'results are sorted');
        assert.ok(all.every((path) => path.endsWith('.txt') || path.endsWith('.md') || path.endsWith('.bin')));

        const text_only = walk_files(root, (path) => path.endsWith('.txt'));
        assert.equal(text_only.length, 2);
        assert.ok(text_only.every((path) => path.endsWith('.txt')));

        assert.deepEqual(walk_files(join(root, 'missing'), () => true), [], 'missing root yields nothing');
        assert.deepEqual(walk_files(join(root, 'empty'), () => true), [], 'empty dir yields nothing');
    });
});

test('command_on_path finds executables on PATH and returns null otherwise', () => {
    with_temp_fixture((root) => {
        writeFileSync(join(root, 'longmemory-test-tool'), '#!/bin/sh\n');
        const env = { PATH: root };
        const found = command_on_path('longmemory-test-tool', env);
        assert.ok(found?.endsWith(join('longmemory-test-tool')));
        assert.equal(command_on_path('definitely-not-a-real-binary-xyz', env), null);
        assert.equal(command_on_path('longmemory-test-tool', { PATH: '' }), null);
    });
});
