/*
*      __                      __  ___
*     / /   ____  ____  ____ _/  |/  /__  ____ ___  ____  _______  __
*    / /   / __ `/ __ `/ __ `/ /|_/ / _ \/ __ `__ \/ __ \/ ___/ / / /
*   / /___/ /_/ / / / / /_/ / /  / /  __/ / / / / / /_/ / /  / /_/ /
*  /_____/\____/_/ /_/\__, /_/  /_/\___/_/ /_/ /_/ /____/_/   \__, /
                     /____/                                 /____/
*
*  cavira oss (c) 2026  -  nullure (c) 2026
*  ----------------------------------------------------------
*  file  : src/connectors/transports/filesystem.test.ts
*  usage : checks the local filesystem transport against a temp tree
*/

import assert from 'node:assert/strict';
import { mkdtemp, mkdir, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { connector_transport_error } from './base.js';
import { filesystem_transport } from './filesystem.js';

const make_tree = async () => {
    const root = await mkdtemp(join(tmpdir(), 'lm-fs-'));
    await mkdir(join(root, 'sub', 'deep'), { recursive: true });
    await mkdir(join(root, 'node_modules', 'pkg'), { recursive: true });
    await writeFile(join(root, 'a.txt'), 'alpha');
    await writeFile(join(root, 'sub', 'b.md'), '# beta');
    await writeFile(join(root, 'sub', 'deep', 'c.txt'), 'gamma');
    await writeFile(join(root, 'node_modules', 'pkg', 'd.txt'), 'ignored');
    await symlink(join(root, 'a.txt'), join(root, 'link.txt'));
    return root;
};

test('filesystem connect rejects a non-directory root', async () => {
    const root = await mkdtemp(join(tmpdir(), 'lm-fs-'));
    const file = join(root, 'file.txt');
    await writeFile(file, 'x');
    const transport = new filesystem_transport({ root: file });
    await assert.rejects(transport.connect(), (error: unknown) => error instanceof connector_transport_error && error.code === 'invalid_root');
});

test('filesystem list walks recursively, skips ignored dirs and symlinks, and honours search', async () => {
    const root = await make_tree();
    const transport = new filesystem_transport({ root });
    await transport.connect();
    const page = await transport.list();
    const paths = page.items.map((item) => item.path).sort();
    assert.deepEqual(paths, ['a.txt', 'sub/b.md', 'sub/deep/c.txt']);
    assert.equal(page.total, 3);

    const searched = await transport.list({ search: 'B.MD' });
    assert.deepEqual(searched.items.map((item) => item.path), ['sub/b.md']);

    const limited = await transport.list({ limit: 2 });
    assert.equal(limited.items.length, 2);
});

test('filesystem fetch reads file text and rejects escapes and oversized files', async () => {
    const root = await make_tree();
    const transport = new filesystem_transport({ root });
    await transport.connect();

    const doc = await transport.fetch('sub/b.md');
    assert.equal(doc.text, '# beta');
    assert.equal(doc.item.path, 'sub/b.md');
    assert.equal(doc.item.etag?.includes(':'), true);

    await assert.rejects(transport.fetch('../outside.txt'), (error: unknown) => error instanceof connector_transport_error && error.code === 'path_escape');
    await assert.rejects(transport.fetch('sub'), (error: unknown) => error instanceof connector_transport_error && error.code === 'not_file');

    const tiny = new filesystem_transport({ root, max_file_bytes: 2 });
    await tiny.connect();
    await assert.rejects(tiny.fetch('a.txt'), (error: unknown) => error instanceof connector_transport_error && error.code === 'file_too_large');
});
