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
 *  file  : src/core/recall/dedupe_assertions.test.ts
 *  usage : checks duplicate assertion collapse across worlds, speakers, and time
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import type { HydroNode } from '../types/hydro_node.js';
import { dedupe_assertions } from './dedupe_assertions.js';

const node = (id: string, overrides: {
    canonical?: string;
    speaker?: string;
    role?: string;
    world_id?: string;
    recorded_at?: number;
} = {}) => ({
    id,
    content_hash: `h-${id}`,
    content: { raw: overrides.canonical ?? 'fact', canonical: overrides.canonical ?? 'fact', summary: '', claims: [] },
    facets: { emotional: null },
    world: { world_id: overrides.world_id ?? 'w1', parent_world_id: null, zone: 'endocortex', scope_path: [] },
    temporal: { valid_from: 0, valid_to: null, observed_at: 100, recorded_at: overrides.recorded_at ?? 100, superseded_at: null },
    contract: {},
    grounding: {},
    state: {},
    vectors: {},
    provenance: {},
    metadata: { speaker: overrides.speaker, role: overrides.role },
}) as unknown as HydroNode;

test('dedupe_assertions collapses identical content and keeps the newest assertion', () => {
    const older = node('old', { recorded_at: 100 });
    const newer = node('new', { recorded_at: 200 });
    const result = dedupe_assertions([older, newer]);
    assert.equal(result.length, 1);
    assert.equal(result[0].id, 'new');
});

test('dedupe_assertions picks newest even when it appears first in retrieval order', () => {
    const newer = node('new', { recorded_at: 200 });
    const older = node('old', { recorded_at: 100 });
    const result = dedupe_assertions([newer, older]);
    assert.equal(result.length, 1);
    assert.equal(result[0].id, 'new');
});

test('dedupe_assertions preserves cross-world, cross-speaker, and distinct content', () => {
    const base = node('base');
    const other_world = node('ow', { world_id: 'w2' });
    const other_speaker = node('os', { speaker: 'assistant' });
    const distinct = node('dc', { canonical: 'different fact' });
    const result = dedupe_assertions([base, other_world, other_speaker, distinct]);
    assert.equal(result.length, 4);
});

test('dedupe_assertions treats speaker and role as interchangeable attribution', () => {
    const by_role = node('r', { role: 'user' });
    const by_speaker = node('s', { speaker: 'user' });
    const result = dedupe_assertions([by_role, by_speaker]);
    assert.equal(result.length, 1, 'speaker ?? role resolves to the same attribution key');
});

test('dedupe_assertions returns an equal-size copy when nothing duplicates', () => {
    const input = [node('a', { canonical: 'one' }), node('b', { canonical: 'two' })];
    const result = dedupe_assertions(input);
    assert.equal(result.length, 2);
    assert.notEqual(result, input, 'always copies so callers cannot mutate retrieval state');
});
