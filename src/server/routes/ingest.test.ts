/*
*      __                      __  ___
*     / /   ____  ____  ____ _/  |/  /__  ____ ___  ____  _______  __
*    / /   / __ `/ __ `/ __ `/ /|_/ / _ \/ __ `__ \/ __ \/ ___/ / / /
*   / /___/ /_/ / / / / /_/ / /  / /  __/ / / / / / /_/ / /  / /_/ /
*  /_____/\____/_/ /_/\__, /_/  /_/\___/_/ /_/ /_/ /_/\____/_/   \__, /
*                      /____/                                 /____/
*
*  cavira oss (c) 2026  -  nullure (c) 2026
*  ----------------------------------------------------------
*  file  : src/server/routes/ingest.test.ts
*  usage  : verifies the /v1/ingest route source validation
*/

import assert from 'node:assert/strict';
import test from 'node:test';
import type { route_context } from '../types.js';
import { api_error } from '../middleware/errors.js';
import { ingest_route } from './ingest.js';

const context = (body: unknown, ingest: (event: unknown) => Promise<unknown> = async (event) => ({ ok: true, event })) => ({
    body,
    header_space: null,
    config: {},
    runtime: {
        write_scope: (requested?: string) => ({ id: requested ?? 'personal', label: 'Personal' }),
        for_space: () => ({
            access: { user_id: 'alice', read_only: false },
            memory: { ingest },
        }),
    },
}) as unknown as route_context;

const rejects_validation = async (body: unknown, match: RegExp) => {
    await assert.rejects(
        () => ingest_route(context(body)),
        (error: unknown) => {
            assert.ok(error instanceof api_error);
            assert.equal(error.status, 400);
            assert.equal(error.code, 'validation_error');
            assert.match(error.message, match);
            return true;
        },
    );
};

test('ingest_route exports a route handler', () => {
    assert.equal(typeof ingest_route, 'function');
});

test('/v1/ingest rejects a wrong-shape source with a validation error, not an internal error', async () => {
    await rejects_validation({ text: 'x', source: { type: 'manual', ref: 's' } }, /source\.id must be a non-empty string/);
});

test('/v1/ingest rejects source with missing or blank id', async () => {
    await rejects_validation({ text: 'x', source: { kind: 'manual', reliability: 1 } }, /source\.id/);
    await rejects_validation({ text: 'x', source: { id: '   ', kind: 'manual', reliability: 1 } }, /source\.id/);
});

test('/v1/ingest rejects source with an unknown kind', async () => {
    await rejects_validation({ text: 'x', source: { id: 'cli', kind: 'bogus', reliability: 1 } }, /source\.kind must be tool, api, document, database, sensor, worlddb, or manual/);
    await rejects_validation({ text: 'x', source: { id: 'cli', reliability: 1 } }, /source\.kind/);
});

test('/v1/ingest rejects source with reliability out of range or non-numeric', async () => {
    await rejects_validation({ text: 'x', source: { id: 'cli', kind: 'manual' } }, /source\.reliability/);
    await rejects_validation({ text: 'x', source: { id: 'cli', kind: 'manual', reliability: 'high' } }, /source\.reliability/);
    await rejects_validation({ text: 'x', source: { id: 'cli', kind: 'manual', reliability: 1.5 } }, /source\.reliability/);
    await rejects_validation({ text: 'x', source: { id: 'cli', kind: 'manual', reliability: -0.1 } }, /source\.reliability/);
    await rejects_validation({ text: 'x', source: { id: 'cli', kind: 'manual', reliability: Number.NaN } }, /source\.reliability/);
});

test('/v1/ingest accepts a valid source and calls memory.ingest', async () => {
    let seen: unknown;
    const result = await ingest_route(
        context({ text: 'x', source: { id: 'cli', kind: 'manual', reliability: 1 } }, async (event) => {
            seen = event;
            return { id: 'mem-1' };
        }),
    );
    assert.equal(result.status, 201);
    const data = result.data as { id?: string; space?: string };
    assert.equal(data.id, 'mem-1');
    assert.equal(data.space, 'personal');
    const event = seen as { user_id?: string; source?: { id?: string; kind?: string; reliability?: number } };
    assert.equal(event.user_id, 'alice');
    assert.deepEqual(event.source, { id: 'cli', kind: 'manual', reliability: 1 });
});
