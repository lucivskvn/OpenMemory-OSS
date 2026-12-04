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
*  file  : src/server/routes/runtime.test.ts
*  usage  : verifies the /v1/runtime route payload shape
*/

import assert from 'node:assert/strict';
import test from 'node:test';
import type { route_context } from '../types.js';
import { runtime_route } from './runtime.js';

const context = (overrides: { cors?: boolean; provider?: string } = {}) => ({
    config: {
        max_payload_size: 1024,
        max_active_requests: 8,
        rate_limit: { window_ms: 60_000, max: 30 },
        mcp_http: true,
        telemetry: false,
        allowed_origins: overrides.cors ? ['https://app.example.com'] : [],
        embedding: overrides.provider ? { provider: overrides.provider } : undefined,
    },
    metrics: { snapshot: () => ({ requests: 3 }) },
    runtime: {
        identity: { user_id: 'alice', display_name: 'Alice', auth: 'token' },
        tenant_id: 'tenant-1',
        space: 'personal',
        spaces: [{ id: 'personal' }],
        access: { read_only: false },
    },
}) as unknown as route_context;

test('runtime_route exports a route handler', () => {
    assert.equal(typeof runtime_route, 'function');
});

test('/v1/runtime reports metrics, limits, features, and identity', async () => {
    const result = await runtime_route(context());
    const data = result.data as {
        metrics?: { requests?: number };
        limits?: { max_payload_size?: number; max_active_requests?: number };
        features?: { mcp_http?: boolean; cors?: boolean; embedding_provider?: string };
        identity?: { user_id?: string; write_space?: string };
    };
    assert.deepEqual(data.metrics, { requests: 3 });
    assert.equal(data.limits?.max_payload_size, 1024);
    assert.equal(data.limits?.max_active_requests, 8);
    assert.equal(data.features?.mcp_http, true);
    assert.equal(data.features?.cors, false);
    assert.equal(data.features?.embedding_provider, 'deterministic');
    assert.equal(data.identity?.user_id, 'alice');
    assert.equal(data.identity?.write_space, 'personal');
});

test('/v1/runtime reflects cors config and a configured embedding provider', async () => {
    const result = await runtime_route(context({ cors: true, provider: 'openai' }));
    const data = result.data as { features?: { cors?: boolean; embedding_provider?: string } };
    assert.equal(data.features?.cors, true);
    assert.equal(data.features?.embedding_provider, 'openai');
});
