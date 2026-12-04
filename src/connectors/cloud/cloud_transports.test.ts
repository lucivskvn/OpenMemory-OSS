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
*  file  : src/connectors/cloud/cloud_transports.test.ts
*  usage : checks OAuth cloud transports with an injected fetch
*/

import assert from 'node:assert/strict';
import test from 'node:test';
import { google_workspace_transport, notion_transport, onedrive_transport, type cloud_transport_options } from './cloud_transports.js';
import { connector_transport_error } from '../transports/base.js';

type handler = (url: string, init?: RequestInit) => Response | Promise<Response>;

const json_response = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const text_response = (body: string, content_type = 'text/plain') =>
    new Response(body, { status: 200, headers: { 'content-type': content_type } });

const transport_options = (handler: handler, extra: cloud_transport_options = {}): cloud_transport_options => ({
    fetch: (async (input: string | URL | Request, init?: RequestInit) => handler(String(input), init)) as typeof fetch,
    requests_per_second: 10_000,
    ...extra,
});

const drive_file = (overrides: Record<string, unknown> = {}) => ({
    id: 'file1',
    name: 'Doc',
    mimeType: 'text/markdown',
    size: '12',
    createdTime: '2024-01-01T00:00:00Z',
    modifiedTime: '2024-02-01T00:00:00Z',
    md5Checksum: 'abc123',
    version: '7',
    webViewLink: 'https://drive.google.com/file/d/file1',
    parents: ['folder1'],
    owners: [{ emailAddress: 'a@b.c' }],
    ...overrides,
});

test('google drive connect requires a token and accepts credentials or options', async () => {
    const transport = new google_workspace_transport('drive', transport_options(() => json_response({})));
    await assert.rejects(transport.connect(), (error: unknown) => error instanceof connector_transport_error && error.code === 'missing_credentials');

    const via_credentials = new google_workspace_transport('drive', transport_options(() => json_response({})));
    await via_credentials.connect({ access_token: 'tok' });
    const via_options = new google_workspace_transport('drive', transport_options(() => json_response({}), { access_token: 'tok' }));
    await via_options.connect();
    const via_env = new google_workspace_transport('drive', transport_options(() => json_response({})));
    process.env.GOOGLE_ACCESS_TOKEN = 'env-tok';
    try {
        await via_env.connect();
    } finally {
        delete process.env.GOOGLE_ACCESS_TOKEN;
    }
});

test('google drive list paginates, filters by folder and search, and maps items', async () => {
    const seen: string[] = [];
    const transport = new google_workspace_transport('drive', transport_options((url) => {
        seen.push(url);
        if (seen.length === 1) {
            const decoded = decodeURIComponent(url).replace(/\+/g, ' ');
            assert.ok(decoded.includes('trashed = false'));
            assert.ok(decoded.includes("'folder1' in parents"));
            assert.ok(decoded.includes("name contains 'needle'"));
            return json_response({ files: [drive_file()], nextPageToken: 'p2' });
        }
        assert.ok(url.includes('pageToken=p2'));
        return json_response({ files: [drive_file({ id: 'file2', name: 'Second' })] });
    }, { folder_id: 'folder1' }));
    await transport.connect({ access_token: 'tok' });
    const page = await transport.list({ search: 'needle', limit: 10 });
    assert.equal(page.items.length, 2);
    assert.equal(page.items[0].name, 'Doc');
    assert.equal(page.items[0].etag, 'abc123');
    assert.equal(page.items[0].metadata.parents !== undefined, true);
    assert.equal(page.next_cursor, null);
});

test('google drive fetch exports Google Docs as markdown and keeps the md5 etag', async () => {
    const transport = new google_workspace_transport('drive', transport_options((url) => {
        if (url.includes('/export?')) return text_response('# Hello\n\nworld', 'text/markdown');
        return json_response(drive_file({ mimeType: 'application/vnd.google-apps.document' }));
    }));
    await transport.connect({ access_token: 'tok' });
    const doc = await transport.fetch('file1');
    assert.equal(doc.text, '# Hello\n\nworld');
    assert.equal(doc.item.etag, 'abc123');
    assert.equal(doc.metadata.provider, 'google_drive');
});

test('google drive fetch downloads binary files via alt=media with checksum fallback', async () => {
    const transport = new google_workspace_transport('drive', transport_options((url) => {
        if (url.includes('alt=media')) return text_response('plain body', 'text/plain');
        return json_response(drive_file({ md5Checksum: undefined, mimeType: 'text/plain' }));
    }));
    await transport.connect({ access_token: 'tok' });
    const doc = await transport.fetch('file1');
    assert.equal(doc.text, 'plain body');
    assert.equal(doc.item.etag?.length, 64);
});

test('google sheets fetch renders titled sheets with tab-separated rows', async () => {
    const transport = new google_workspace_transport('sheets', transport_options((url) => {
        if (url.includes('sheets.googleapis.com')) {
            return json_response({
                properties: { locale: 'en_US', timeZone: 'UTC' },
                sheets: [{
                    properties: { title: 'Budget' },
                    data: [{ rowData: [{ values: [{ formattedValue: 'Item' }, { formattedValue: 'Cost' }] }, { values: [{ formattedValue: 'Coffee' }, { userEnteredValue: { formulaValue: '=1+1' } }] }] }],
                }],
            });
        }
        return json_response({ files: [], nextPageToken: null });
    }));
    await transport.connect({ access_token: 'tok' });
    const doc = await transport.fetch('sheet1');
    assert.ok(doc.text.includes('# Budget'));
    assert.ok(doc.text.includes('Item\tCost'));
    assert.ok(doc.text.includes('Coffee\t=1+1'));
    assert.equal(doc.metadata.provider, 'google_sheets');
});

test('google slides fetch renders the title and numbered slides', async () => {
    const transport = new google_workspace_transport('slides', transport_options((url) => {
        if (url.includes('slides.googleapis.com')) {
            return json_response({
                title: 'Deck',
                pageSize: { width: { magnitude: 1 } },
                slides: [
                    { pageElements: [{ shape: { text: { textElements: [{ textRun: { content: 'Intro ' } }, { textRun: { content: 'slide' } }] } } }] },
                    { pageElements: [{ shape: { text: { textElements: [{ textRun: { content: 'Second' } }] } } }] },
                ],
            });
        }
        return json_response({ files: [] });
    }));
    await transport.connect({ access_token: 'tok' });
    const doc = await transport.fetch('deck1');
    assert.ok(doc.text.startsWith('# Deck'));
    assert.ok(doc.text.includes('# Slide 1\n\nIntro slide'));
    assert.ok(doc.text.includes('# Slide 2\n\nSecond'));
    assert.equal(doc.metadata.slide_count, 2);
});

test('onedrive list walks nextLink pages and maps drive items', async () => {
    const urls: string[] = [];
    const transport = new onedrive_transport(transport_options((url) => {
        urls.push(url);
        if (urls.length === 1) {
            assert.ok(url.includes('/me/drive/root/children'));
            return json_response({
                value: [
                    { id: 'f1', name: 'a.txt', file: { mimeType: 'text/plain' }, size: 5, webUrl: 'https://x', eTag: 'e1', createdDateTime: '2024-01-01T00:00:00Z', lastModifiedDateTime: '2024-01-02T00:00:00Z' },
                    { id: 'd1', name: 'folder', folder: {} },
                ],
                '@odata.nextLink': 'https://graph.microsoft.com/v1.0/me/drive/root/children?$skip=2',
            });
        }
        return json_response({ value: [{ id: 'f2', name: 'b.txt', file: { mimeType: 'text/plain' } }] });
    }));
    await transport.connect({ access_token: 'tok' });
    const page = await transport.list();
    assert.equal(page.items.length, 2);
    assert.equal(page.items[0].name, 'a.txt');
    assert.equal(page.items[0].etag, 'e1');
    assert.equal(page.next_cursor, null);
});

test('onedrive search builds an encoded query URL and fetch downloads content', async () => {
    const urls: string[] = [];
    const transport = new onedrive_transport(transport_options((url) => {
        urls.push(url);
        if (url.includes('/search(')) return json_response({ value: [] });
        if (url.includes('/content')) return text_response('file body', 'text/plain');
        return json_response({ id: 'i1', name: 'doc.txt', file: { mimeType: 'text/plain' }, eTag: 'tag' });
    }));
    await transport.connect({ access_token: 'tok' });
    await transport.list({ search: "it's here" });
    assert.ok(decodeURIComponent(urls[0]).includes("search(q='it's here')"));
    const doc = await transport.fetch('i1');
    assert.equal(doc.text, 'file body');
    assert.equal(doc.item.etag, 'tag');
});

test('notion list posts to search with the API version header and maps pages', async () => {
    let saw_version = '';
    const transport = new notion_transport(transport_options((url, init) => {
        assert.ok(url.includes('api.notion.com/v1/search'));
        const headers = new Headers(init?.headers);
        saw_version = headers.get('notion-version') ?? '';
        assert.equal(headers.get('authorization'), 'Bearer ntok');
        return json_response({
            results: [{ id: 'p1', url: 'https://notion.so/p1', properties: { Name: { type: 'title', title: [{ plain_text: 'My Page' }] } }, created_time: '2024-01-01T00:00:00Z', last_edited_time: '2024-01-02T00:00:00Z' }],
            has_more: false,
            next_cursor: null,
        });
    }));
    await transport.connect({ access_token: 'ntok' });
    const page = await transport.list({ search: 'page' });
    assert.equal(page.items[0].name, 'My Page');
    assert.equal(page.items[0].kind, 'page');
    assert.equal(saw_version, '2022-06-28');
});

test('notion fetch renders block prefixes and recurses into children', async () => {
    const transport = new notion_transport(transport_options((url) => {
        if (url.includes('/blocks/p1/children')) {
            return json_response({
                results: [
                    { id: 'b1', type: 'heading_1', heading_1: { rich_text: [{ plain_text: 'Title' }] }, has_children: false },
                    { id: 'b2', type: 'bulleted_list_item', bulleted_list_item: { rich_text: [{ plain_text: 'point' }] }, has_children: true },
                    { id: 'b3', type: 'to_do', to_do: { checked: true, rich_text: [{ plain_text: 'done' }] }, has_children: false },
                    { id: 'b4', type: 'quote', quote: { rich_text: [{ plain_text: 'wise' }] }, has_children: false },
                ],
                has_more: false,
                next_cursor: null,
            });
        }
        if (url.includes('/blocks/b2/children')) {
            return json_response({ results: [{ id: 'b2c', type: 'paragraph', paragraph: { rich_text: [{ plain_text: 'nested' }] }, has_children: false }], has_more: false });
        }
        if (url.includes('/pages/')) {
            return json_response({ id: 'p1', properties: { Name: { type: 'title', title: [{ plain_text: 'Page' }] } } });
        }
        return json_response({ results: [] });
    }));
    await transport.connect({ access_token: 'ntok' });
    const doc = await transport.fetch('p1');
    assert.ok(doc.text.includes('# Page'));
    assert.ok(doc.text.includes('# Title'));
    assert.ok(doc.text.includes('- point'));
    assert.ok(doc.text.includes('- [x] done'));
    assert.ok(doc.text.includes('> wise'));
    assert.ok(doc.text.includes('nested'));
});

test('cloud transports surface retryable http errors', async () => {
    const transport = new onedrive_transport(transport_options(() => new Response('boom', { status: 503, statusText: 'Unavailable' }), { max_retries: 0 }));
    await transport.connect({ access_token: 'tok' });
    await assert.rejects(transport.list(), (error: unknown) => error instanceof connector_transport_error && error.code === 'http_error' && error.retryable === true);
});
