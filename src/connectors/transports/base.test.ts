/*
*      __                      __  ___
*     / /   ____  ____  ____ _/  |/  /__  ____ ___  ____  _______  __
*    / /   / __ \/ __ \/ __ `/ /|_/ / _ \/ __ `__ \/ __ \/ ___/ / / /
*   / /___/ /_/ / / / / /_/ / /  / /  __/ / / / / / /_/ / /  / /_/ /
*  /_____/\____/_/ /_/\__, /_/  /_/\___/_/ /_/ /_\/\____/_/   \__, /
*                     /____/                                 /____/
 *
 *  cavira oss (c) 2026  -  nullure (c) 2026
 *  ----------------------------------------------------------
 *  file  : src/connectors/transports/base.test.ts
 *  usage : tests SSRF and redirect guards in the transport request layer
 */


import test from 'node:test';
import assert from 'node:assert/strict';
import { connector_transport, connector_transport_error, type connector_transport_options } from './base.js';
import type { source_capability, source_context, source_document, source_page, source_query } from './types.js';

class test_transport extends connector_transport {
    readonly id = 'test';
    readonly display_name = 'Test';
    readonly capabilities: readonly source_capability[] = ['list', 'fetch'];

    constructor(options: connector_transport_options & { fetch: typeof fetch }) {
        super({ ...options, requests_per_second: 1000, timeout_ms: 5_000 });
    }

    protected async list_items(_query: source_query, _context: source_context): Promise<source_page> {
        return { items: [], next_cursor: null, total: 0, metadata: {} };
    }

    protected async fetch_item(item_id: string): Promise<source_document> {
        throw new Error(`unexpected fetch_item ${item_id}`);
    }

    call(url: string, init?: RequestInit): Promise<Response> {
        return this.request(url, init);
    }
}

const ok_fetch = (async () => new Response('body', { status: 200 })) as typeof fetch;

test('rejects non-http(s) source URLs', async () => {
    const transport = new test_transport({ fetch: ok_fetch });
    await assert.rejects(transport.call('file:///etc/passwd'), (error: unknown) => {
        assert.ok(error instanceof connector_transport_error);
        assert.equal(error.code, 'invalid_url');
        return true;
    });
});

test('rejects loopback and private literal addresses', async () => {
    const transport = new test_transport({ fetch: ok_fetch });
    for (const url of [
        'http://localhost:8080/admin',
        'http://127.0.0.1/',
        'http://169.254.169.254/latest/meta-data',
        'http://10.0.0.5/internal',
        'http://192.168.1.1/',
        'http://[::1]/',
        'http://[fd00::1]/',
    ]) {
        await assert.rejects(transport.call(url), (error: unknown) => {
            assert.ok(error instanceof connector_transport_error);
            assert.equal(error.code, 'blocked_address', url);
            return true;
        });
    }
});

test('allow_private_hosts opts back into private addressing', async () => {
    const transport = new test_transport({ fetch: ok_fetch, allow_private_hosts: true });
    const response = await transport.call('http://127.0.0.1:9/');
    assert.equal(response.status, 200);
});

test('redirect to a private address is blocked before the second request', async () => {
    const seen: string[] = [];
    const fetcher = (async (input: unknown) => {
        seen.push(String(input));
        return new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/latest/meta-data' } });
    }) as typeof fetch;
    const transport = new test_transport({ fetch: fetcher });
    await assert.rejects(transport.call('https://example.com/start'), (error: unknown) => {
        assert.ok(error instanceof connector_transport_error);
        assert.equal(error.code, 'blocked_address');
        return true;
    });
    assert.equal(seen.length, 1);
});

test('public redirect is followed and returned', async () => {
    const seen: string[] = [];
    const fetcher = (async (input: unknown) => {
        const url = String(input);
        seen.push(url);
        if (url.endsWith('/start')) {
            return new Response(null, { status: 301, headers: { location: '/final' } });
        }
        return new Response('done', { status: 200 });
    }) as typeof fetch;
    const transport = new test_transport({ fetch: fetcher });
    const response = await transport.call('https://example.com/start');
    assert.equal(response.status, 200);
    assert.equal(await response.text(), 'done');
    assert.equal(seen.length, 2);
    assert.ok(seen[1].endsWith('/final'));
});

test('redirect loops stop after the hop limit', async () => {
    const fetcher = (async () => new Response(null, { status: 302, headers: { location: '/again' } })) as typeof fetch;
    const transport = new test_transport({ fetch: fetcher });
    await assert.rejects(transport.call('https://example.com/loop'), (error: unknown) => {
        assert.ok(error instanceof connector_transport_error);
        assert.equal(error.code, 'too_many_redirects');
        return true;
    });
});
