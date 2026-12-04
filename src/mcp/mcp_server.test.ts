/*
*      __                      __  ___
*     / /   ____  ____  ____ _/  |/  /__  ____ ___  ____  _______  __
*    / /   / __ \/ __ \/ __ `/ /|_/ / _ \/ __ `__ \/ __ \/ ___/ / / /
*   / /___/ /_/ / / / / /_/ / /  / /  __/ / / / / / /_/ / /  / /_/ /
*  /_____/\____/_/ /_/\__, /_/  /_/\___/_/ /_/ /_/\____/_/   \__, /
*                     /____/                                 /____/
 *
 *  cavira oss (c) 2026  -  nullure (c) 2026
 *  ----------------------------------------------------------
 *  file  : src/mcp/mcp_server.test.ts
 *  usage : verifies resource registration fails closed on a restricted tool allowlist
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createMemory } from '../core/create_memory.js';
import { create_longmemory_mcp } from './mcp_server.js';
import { mcp_runtime } from './runtime.js';

const connect_client = async (runtime: mcp_runtime) => {
    const { server } = create_longmemory_mcp({ runtime });
    const [server_side, client_side] = InMemoryTransport.createLinkedPair();
    await server.connect(server_side);
    const client = new Client({ name: 'test', version: '0.0.0' });
    await client.connect(client_side);
    return client;
};

test('a restricted tool allowlist hides every memory resource', async () => {
    const memory = createMemory({ store: 'memory' });
    const runtime = new mcp_runtime({
        memory, tenant_id: 'default', user_id: 'alice', project_id: 'release',
        allowed_tools: ['longmemory_recall'],
    });
    const client = await connect_client(runtime);
    try {
        // With no resources registered the SDK answers resources/list with method-not-found.
        const resources = await client.listResources().then((result) => result.resources).catch((error: unknown) => {
            assert.equal((error as { code?: number }).code, -32601);
            return [];
        });
        assert.equal(resources.length, 0);
        assert.ok((await client.listTools()).tools.every((tool) => tool.name === 'longmemory_recall'));
    } finally {
        await client.close();
        await memory.close();
    }
});

test('the default allowlist still exposes resources', async () => {
    const memory = createMemory({ store: 'memory' });
    const runtime = new mcp_runtime({ memory, tenant_id: 'default', user_id: 'alice', project_id: 'release' });
    const client = await connect_client(runtime);
    try {
        assert.ok((await client.listResources()).resources.length > 0);
    } finally {
        await client.close();
        await memory.close();
    }
});
