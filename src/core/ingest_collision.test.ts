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
 *  file  : src/core/ingest_collision.test.ts
 *  usage : verifies caller-chosen ingest ids cannot squat another user's node
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { createMemory } from './create_memory.js';

test('a caller-chosen id colliding across users namespaces instead of blocking', async () => {
    const memory = createMemory({ store: 'memory' });
    const at = 1_700_000_000_000;
    const first = await memory.ingest({ id: 'shared-id', user_id: 'user-a', text: 'alpha fact', at });
    const second = await memory.ingest({ id: 'shared-id', user_id: 'user-b', text: 'beta fact', at });
    assert.notEqual(second.node.id, first.node.id, 'second user must not inherit or block on the first user\'s node id');
    const repeat = await memory.ingest({ id: 'shared-id', user_id: 'user-b', text: 'beta fact', at });
    assert.equal(repeat.node.id, second.node.id, 'the namespaced id must dedup deterministically per user');
    await memory.close();
});

test('same user reusing an id with different content is still refused', async () => {
    const memory = createMemory({ store: 'memory' });
    await memory.ingest({ id: 'same-user-id', user_id: 'user-a', text: 'original fact' });
    await assert.rejects(
        memory.ingest({ id: 'same-user-id', user_id: 'user-a', text: 'changed fact entirely' }),
        /refusing identity or scope change/);
    await memory.close();
});
