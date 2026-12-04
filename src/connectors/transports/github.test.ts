/*
*      __                      __  ___
*     / /   ____  ____  ____ _/  |/  /__  ____ ___  ____  _______  __
*    / /   / __ `/ __ `/ __ `/ /|_/ / _ \/ __ `__ \/ __ \/ ___/ / / /
*   / /___/ /_/ / / / / /_/ / /  / /  __/ / / / / / /_/ / /  / /_/ /
*  /_____/\____/_/ /_/\__, /_/  /_/\___/_/ /_/ /_ /____/_/   \__, /
                     /____/                                 /____/
*
*  cavira oss (c) 2026  -  nullure (c) 2026
*  ----------------------------------------------------------
*  file  : src/connectors/transports/github.test.ts
*  usage : checks the GitHub transport with an injected fetch
*/

import assert from 'node:assert/strict';
import test from 'node:test';
import { connector_transport_error } from './base.js';
import { github_transport, type github_transport_options } from './github.js';

const HOST = 'https://93.184.216.34';

type handler = (url: string, init?: RequestInit) => Response | Promise<Response>;

const json = (body: unknown, headers: Record<string, string> = {}) =>
    new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json', ...headers } });

const options = (handler: handler, extra: Partial<github_transport_options> = {}): github_transport_options => ({
    fetch: (async (input: string | URL | Request, init?: RequestInit) => handler(String(input), init)) as typeof fetch,
    requests_per_second: 10_000,
    base_url: HOST,
    owner: 'octo',
    repo: 'repo',
    ...extra,
});

const repository_payload = {
    id: 1,
    node_id: 'R_1',
    full_name: 'octo/repo',
    description: 'test repo',
    private: false,
    default_branch: 'main',
    html_url: 'https://github.com/octo/repo',
    size: 100,
    open_issues_count: 3,
    topics: ['a'],
};

const tree_payload = {
    truncated: false,
    tree: [
        { path: 'src', type: 'tree', sha: 'd1', mode: '040000', url: `${HOST}/git/trees/d1` },
        { path: 'src/app.ts', type: 'blob', sha: 'b1', size: 10, mode: '100644', url: `${HOST}/git/blobs/b1` },
        { path: 'README.md', type: 'blob', sha: 'b2', size: 20, mode: '100644', url: `${HOST}/git/blobs/b2` },
    ],
};

const file_content = (path: string) => ({
    type: 'file',
    encoding: 'base64',
    content: Buffer.from(`contents of ${path}`).toString('base64'),
    sha: 'sha1',
    size: 15,
    html_url: `${HOST}/blob/main/${path}`,
    download_url: `${HOST}/raw/${path}`,
    git_url: `${HOST}/git/blobs/sha1`,
    url: `${HOST}/contents/${path}`,
});

const base_handler = (overrides: Record<string, handler> = {}): handler => (url) => {
    for (const [needle, fn] of Object.entries(overrides)) {
        if (url.includes(needle)) return fn(url);
    }
    if (url.includes('/git/trees/')) return json(tree_payload);
    if (url.includes('/contents/')) return json(file_content('x'));
    if (url.includes('/languages')) return json({ TypeScript: 100 });
    if (url.includes('/branches')) return json([{ name: 'main', commit: { sha: 'c1' } }]);
    if (url.includes('/tags')) return json([]);
    if (url.includes('/releases')) return json([]);
    if (url.includes('/contributors')) return json([]);
    if (url.includes('/repos/octo/repo')) return json(repository_payload);
    return json([]);
};

test('github_transport requires owner and repo', () => {
    assert.throws(() => new github_transport({ ...options(base_handler()), owner: '', repo: 'r' }), (error: unknown) => error instanceof connector_transport_error && error.code === 'invalid_config');
    assert.throws(() => new github_transport({ ...options(base_handler()), owner: 'o', repo: ' ' }), (error: unknown) => error instanceof connector_transport_error);
});

test('github connect fetches the repository and sends api version and token headers', async () => {
    const seen_headers: Headers[] = [];
    const transport = new github_transport(options((url, init) => {
        seen_headers.push(new Headers(init?.headers));
        return base_handler()(url);
    }, { token: 'ghp_x' }));
    await transport.connect();
    const saw_headers = seen_headers[0];
    assert.equal(saw_headers.get('x-github-api-version'), '2022-11-28');
    assert.equal(saw_headers.get('authorization'), 'Bearer ghp_x');
    assert.equal(saw_headers.get('accept'), 'application/vnd.github+json');
});

test('github list returns tree files with kind, search, path filters, and directory entries', async () => {
    const transport = new github_transport(options(base_handler(), { owner: 'octo', repo: 'repo' }));
    await transport.connect();

    const all = await transport.list();
    const paths = all.items.map((item) => item.path).sort();
    assert.deepEqual(paths, ['README.md', 'src/app.ts']);

    const with_dirs = await transport.list({ kinds: ['file', 'directory'] });
    assert.deepEqual(with_dirs.items.map((item) => item.path).sort(), ['README.md', 'src', 'src/app.ts']);
    assert.deepEqual(with_dirs.items.map((item) => item.kind).sort(), ['directory', 'file', 'file']);

    const files_only = await transport.list({ kinds: ['file'] });
    assert.deepEqual(files_only.items.map((item) => item.kind), ['file', 'file']);

    const searched = await transport.list({ search: 'readme' });
    assert.equal(searched.items.length, 1);
    assert.equal(searched.items[0].path, 'README.md');

    const pathed = await transport.list({ path: 'src' });
    assert.deepEqual(pathed.items.map((item) => item.path), ['src/app.ts']);
});

test('github list paginates issues and excludes pull requests from the issue feed', async () => {
    const transport = new github_transport(options((url) => {
        if (url.includes('/issues?')) {
            return json([
                { number: 1, title: 'Bug', pull_request: { url: 'x' }, html_url: 'h1' },
                { number: 2, title: 'Real issue', html_url: 'h2', body: 'details' },
            ]);
        }
        return base_handler()(url);
    }, { owner: 'octo', repo: 'repo' }));
    await transport.connect();
    const page = await transport.list({ kinds: ['issue'], limit: 2 });
    assert.equal(page.items.length, 1);
    assert.equal(page.items[0].kind, 'issue');
    assert.equal(page.items[0].name, 'Real issue');
});

test('github fetch decodes base64 file content and attaches commit history', async () => {
    const transport = new github_transport(options((url) => {
        if (url.includes('/commits?path=')) return json([{ sha: 'c9', commit: { message: 'edit' } }]);
        if (url.includes('/contents/')) return json(file_content('src/app.ts'));
        return base_handler()(url);
    }, { owner: 'octo', repo: 'repo' }));
    await transport.connect();
    const listed = await transport.list();
    const file_item = listed.items.find((item) => item.path === 'src/app.ts');
    assert.ok(file_item);

    const doc = await transport.fetch(file_item.id);
    assert.equal(doc.text, 'contents of src/app.ts');
    assert.equal(doc.item.path, 'src/app.ts');
    const history = doc.metadata.commit_history as Array<{ sha: string }>;
    assert.equal(history[0].sha, 'c9');
});

test('github fetch rejects foreign ids and unsupported kinds', async () => {
    const transport = new github_transport(options(base_handler(), { owner: 'octo', repo: 'repo' }));
    await transport.connect();
    await assert.rejects(transport.fetch('github:other/repo:file:x'), (error: unknown) => error instanceof connector_transport_error && error.code === 'invalid_item_id');
    await assert.rejects(transport.fetch('github:octo/repo:bogus:x'), (error: unknown) => error instanceof connector_transport_error && error.code === 'unsupported_item');
});

test('github issue and commit fetches compose readable text', async () => {
    const transport = new github_transport(options((url) => {
        if (url.includes('/issues/5/comments')) return json([{ user: { login: 'alice' }, body: 'me too' }]);
        if (url.includes('/issues/5/events')) return json([]);
        if (url.includes('/issues/5')) return json({ number: 5, title: 'Crash', body: 'it broke', html_url: 'h', state: 'open' });
        if (url.includes('/commits/abc')) return json({ sha: 'abc', commit: { message: 'fix bug\n\ndetails', author: { name: 'Bob', date: '2024-01-01' } }, files: [{ status: 'modified', filename: 'a.ts', additions: 3, deletions: 1 }] });
        return base_handler()(url);
    }, { owner: 'octo', repo: 'repo' }));
    await transport.connect();

    const issue = await transport.fetch('github:octo/repo:issue:5');
    assert.ok(issue.text.includes('# Crash'));
    assert.ok(issue.text.includes('## alice\nme too'));

    const commit = await transport.fetch('github:octo/repo:commit:abc');
    assert.ok(commit.text.includes('fix bug'));
    assert.ok(commit.text.includes('Author: Bob'));
    assert.ok(commit.text.includes('- modified a.ts (+3/-1)'));
});

test('github api_json caches by etag and serves 304 responses from cache', async () => {
    let language_calls = 0;
    const transport = new github_transport(options((url, init) => {
        if (url.includes('/languages')) {
            language_calls++;
            if (new Headers(init?.headers).get('if-none-match') === '"l1"') {
                return new Response(null, { status: 304 });
            }
            return json({ TypeScript: 100 }, { etag: '"l1"' });
        }
        return base_handler()(url);
    }, { owner: 'octo', repo: 'repo' }));
    await transport.connect();
    const first = await transport.inspect_repository();
    const second = await transport.inspect_repository();
    assert.equal(language_calls, 2);
    assert.deepEqual(second.languages, first.languages);
});

test('github truncated trees fall back to recursive contents walk', async () => {
    const transport = new github_transport(options((url) => {
        if (url.includes('/git/trees/')) return json({ truncated: true, tree: [] });
        if (url.includes('/contents/')) return json([{ path: 'd/f.txt', type: 'file', sha: 's', size: 1, url: 'u' }]);
        return base_handler()(url);
    }, { owner: 'octo', repo: 'repo' }));
    await transport.connect();
    const page = await transport.list();
    assert.equal(page.items.some((item) => item.path === 'd/f.txt'), true);
});
