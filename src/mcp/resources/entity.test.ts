/*
*      __                      __  ___
*     / /   ____  ____  ____ _/  |/  /__  ____ ___  ____  _______  __
*    / /   / __ `/ __ `/ __ `/ /|_/ / _ / __ `__ / __ / ___/ / / /
*   / /___/ /_/ / / / / /_/ / /  / /  __/ / / / / / /_/ / /  / /_/ /
*  /_____/\____/_/ /_//____/_/   \__, /
*                      /____/                                 /____/
*
*  cavira oss (c) 2026  -  nullure (c) 2026
*  ----------------------------------------------------------
*  file  : src/mcp/resources/entity.test.ts
*  usage  : verifies permission-scoped entity resource reads
*/

import assert from 'node:assert/strict';
import test from 'node:test';
import { register_entity_resource } from './entity.js';

type ResourceHandler = (uri: URL, values: Record<string, unknown>) => Promise<{ contents: Array<{ text: string }> }>;

const register = (runtime: Record<string, unknown>) => {
    const resources: Array<{ name: string; handler: ResourceHandler }> = [];
    const server = {
        registerResource: (name: string, _template: unknown, _config: unknown, handler: ResourceHandler) =>
            resources.push({ name, handler }),
    };
    register_entity_resource(server as never, runtime as never);
    return resources;
};

const runtime_with = (overrides: Record<string, unknown> = {}) => ({
    memory: {
        getEntity: async (id: string) => ({ id, world_ids: ['w1', 'w2'] }),
        getWorld: async (id: string) => ({ id, metadata: { project_id: 'proj-1' } }),
        ...((overrides.memory as Record<string, unknown> | undefined) ?? {}),
    },
    access: { user_id: 'user-1', project_id: null, ...(overrides.access as Record<string, unknown> | undefined) },
    audit: { record: async () => {} },
    space_id: 'space-1',
    requested_space: null,
});

test('register_entity_resource registers the longmemory-entity resource', () => {
    const resources = register(runtime_with());
    assert.equal(resources.length, 1);
    assert.equal(resources[0].name, 'longmemory-entity');
});

test('entity resource returns null for unknown entities', async () => {
    const resources = register(runtime_with({ memory: { getEntity: async () => null } }));
    const result = await resources[0].handler(new URL('longmemory://entity/x'), { entity_id: 'missing' });
    assert.equal(JSON.parse(result.contents[0].text), null);
});

test('entity resource filters world_ids through project-scoped world readability', async () => {
    const resources = register(runtime_with({
        access: { project_id: 'proj-1' },
        memory: {
            getEntity: async () => ({ id: 'e1', world_ids: ['w1', 'w2'] }),
            getWorld: async (id: string) => ({
                id,
                metadata: { project_id: id === 'w1' ? 'proj-1' : 'other-proj' },
            }),
        },
    }));
    const result = await resources[0].handler(new URL('longmemory://entity/e1'), { entity_id: 'e1' });
    const payload = JSON.parse(result.contents[0].text) as { world_ids: string[] };
    assert.deepEqual(payload.world_ids, ['w1']);
});

test('entity resource denies when a project pin leaves no readable worlds', async () => {
    const resources = register(runtime_with({
        access: { project_id: 'proj-1' },
        memory: {
            getEntity: async () => ({ id: 'e1', world_ids: ['w2'] }),
            getWorld: async () => ({ id: 'w2', metadata: { project_id: 'other' } }),
        },
    }));
    await assert.rejects(
        resources[0].handler(new URL('longmemory://entity/e1'), { entity_id: 'e1' }),
        /permission denied/,
    );
});

test('entity resource surfaces all worlds when unpinned', async () => {
    const resources = register(runtime_with());
    const result = await resources[0].handler(new URL('longmemory://entity/e1'), { entity_id: 'e1' });
    const payload = JSON.parse(result.contents[0].text) as { world_ids: string[] };
    assert.deepEqual(payload.world_ids, ['w1', 'w2']);
});
