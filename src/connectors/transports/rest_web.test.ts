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
*  file  : src/connectors/transports/rest_web.test.ts
*  usage : checks the generic REST, web, sitemap, and RSS transports
*/

import assert from 'node:assert/strict';
import test from 'node:test';
import { connector_transport_error } from './base.js';
import { rest_transport } from './rest.js';
import { rss_transport, sitemap_transport, web_transport } from './web.js';

type handler = (url: string, init?: RequestInit) => Response | Promise<Response>;

const json_response = (body: unknown, headers: Record<string, string> = {}) =>
    new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json', ...headers } });

const options_with = (handler: handler) => ({
    fetch: (async (input: string | URL | Request, init?: RequestInit) => handler(String(input), init)) as typeof fetch,
    requests_per_second: 10_000,
});

const HOST = 'https://93.184.216.34';

test('rest_transport requires list_url and maps list responses with field paths', async () => {
    const missing = new rest_transport({ ...options_with(() => json_response({})), id: 'x', display_name: 'X', list_url: '' });
    await assert.rejects(missing.connect(), (error: unknown) => error instanceof connector_transport_error && error.code === 'invalid_config');

    const seen: string[] = [];
    const transport = new rest_transport({
        ...options_with((url) => {
            seen.push(url);
            return json_response({
                data: { rows: [{ rid: 'r1', title: 'First', link: `${HOST}/r1` }, { rid: 'r2', title: 'Second' }] },
                meta: { next: 'cursor-9', total: 42 },
            });
        }),
        id: 'custom',
        display_name: 'Custom',
        list_url: `${HOST}/api/items`,
        response_path: 'data.rows',
        next_cursor_path: 'meta.next',
        total_path: 'meta.total',
        fields: { id: 'rid', name: 'title', uri: 'link' },
    });
    await transport.connect();
    const page = await transport.list({ cursor: 'c1', limit: 5, search: 'find', since: '2024-01-01' });
    const url = new URL(seen[0]);
    assert.equal(url.searchParams.get('cursor'), 'c1');
    assert.equal(url.searchParams.get('limit'), '5');
    assert.equal(url.searchParams.get('query'), 'find');
    assert.equal(url.searchParams.get('since'), '2024-01-01');
    assert.equal(page.items.length, 2);
    assert.equal(page.items[0].id, 'r1');
    assert.equal(page.items[0].name, 'First');
    assert.equal(page.items[0].uri, `${HOST}/r1`);
    assert.equal(page.items[1].name, 'Second');
    assert.equal(page.next_cursor, 'cursor-9');
    assert.equal(page.total, 42);
});

test('rest_transport rejects a non-array response and sends bearer auth', async () => {
    const transport = new rest_transport({
        ...options_with(() => json_response({ nope: true })),
        id: 'x',
        display_name: 'X',
        list_url: `${HOST}/list`,
        response_path: 'items',
        auth_header: 'x-api-key',
        auth_prefix: '',
    });
    await transport.connect({ token: 'secret' });
    await assert.rejects(transport.list(), (error: unknown) => error instanceof connector_transport_error && error.code === 'invalid_response');

    let saw_auth = '';
    const authed = new rest_transport({
        ...options_with((_url, init) => {
            saw_auth = new Headers(init?.headers).get('x-api-key') ?? '';
            return json_response({ items: [] });
        }),
        id: 'x',
        display_name: 'X',
        list_url: `${HOST}/list`,
        response_path: 'items',
        auth_header: 'x-api-key',
        auth_prefix: '',
    });
    await authed.connect({ token: 'secret' });
    await authed.list();
    assert.equal(saw_auth, 'secret');
});

test('rest_transport fetch_item substitutes {id} and splits JSON vs binary', async () => {
    const urls: string[] = [];
    const transport = new rest_transport({
        ...options_with((url) => {
            urls.push(url);
            if (url.includes('items/r%201')) return json_response({ id: 'r 1', body: { text: 'hello json' } });
            return new Response('raw bytes', { status: 200, headers: { 'content-type': 'text/plain' } });
        }),
        id: 'x',
        display_name: 'X',
        list_url: `${HOST}/list`,
        item_url: `${HOST}/items/{id}`,
        fields: { text: 'body.text' },
    });
    await transport.connect();

    const json_doc = await transport.fetch('r 1');
    assert.equal(json_doc.text, 'hello json');
    assert.equal(json_doc.item.id, 'r 1');
    assert.ok(urls[0].includes('items/r%201'));

    const bin_doc = await transport.fetch('r2');
    assert.equal(bin_doc.text, 'raw bytes');
    assert.equal(bin_doc.item.mime_type, 'text/plain');
});

test('web_transport lists configured urls and fetches page text with headers', async () => {
    const transport = new web_transport({
        ...options_with((url) => {
            assert.ok(url.startsWith(HOST));
            return new Response('<html><body><p>Hello &amp; welcome</p><script>x()</script></body></html>', {
                status: 200,
                headers: { 'content-type': 'text/html; charset=utf-8', etag: '"v1"', 'last-modified': 'Wed, 01 Jan 2025 00:00:00 GMT' },
            });
        }),
        urls: [`${HOST}/a`, `${HOST}/a`, `${HOST}/docs/page`],
    });
    await transport.connect();
    const page = await transport.list();
    assert.equal(page.items.length, 2);
    assert.equal(page.items[0].name, 'a');

    const searched = await transport.list({ search: 'docs' });
    assert.equal(searched.items.length, 1);
    assert.equal(searched.items[0].name, 'page');

    const doc = await transport.fetch(`${HOST}/a`);
    assert.ok(doc.text.includes('Hello & welcome'));
    assert.equal(doc.text.includes('x()'), false);
    assert.equal(doc.item.etag, '"v1"');
    assert.equal(doc.item.updated_at, 'Wed, 01 Jan 2025 00:00:00 GMT');
});

test('sitemap_transport parses loc entries and filters by search', async () => {
    const transport = new sitemap_transport({
        ...options_with(() => new Response(`<?xml version="1.0"?><urlset><url><loc>${HOST}/one</loc></url><url><loc>${HOST}/two</loc></url></urlset>`, { headers: { 'content-type': 'application/xml' } })),
        sitemap_url: `${HOST}/sitemap.xml`,
    });
    await transport.connect();
    const all = await transport.list();
    assert.equal(all.items.length, 2);
    const filtered = await transport.list({ search: 'two' });
    assert.equal(filtered.items.length, 1);
    assert.equal(filtered.items[0].uri, `${HOST}/two`);
});

test('rss_transport parses items with link, title, dates, and search', async () => {
    const feed = `<?xml version="1.0"?><rss><channel><title>Feed</title>
        <item><title>First post</title><link>${HOST}/p1</link><pubDate>Mon, 01 Jan 2024 00:00:00 GMT</pubDate><description>Hello world</description></item>
        <item><guid>g2</guid><title>Second</title><link>${HOST}/p2</link><description>Other</description></item>
        </channel></rss>`;
    const transport = new rss_transport({
        ...options_with(() => new Response(feed, { headers: { 'content-type': 'application/rss+xml' } })),
        feed_url: `${HOST}/feed.xml`,
    });
    await transport.connect();
    const page = await transport.list();
    assert.equal(page.items.length, 2);
    assert.equal(page.items[0].kind, 'feed_entry');
    assert.equal(page.items[0].name, 'First post');
    assert.equal(page.items[0].uri, `${HOST}/p1`);
    assert.equal(page.items[0].created_at, 'Mon, 01 Jan 2024 00:00:00 GMT');
    assert.equal(page.items[1].etag, 'g2');
    assert.equal(page.metadata.title, 'Feed');

    const searched = await transport.list({ search: 'hello' });
    assert.equal(searched.items.length, 1);
});
