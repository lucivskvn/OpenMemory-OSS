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
*  file  : src/core/resolver/entity_candidate_index.test.ts
*  usage  : verifies the candidate index name keys, constraints, and clears
*/

import assert from 'node:assert/strict';
import test from 'node:test';
import type { Entity, EntityMention } from '../types/entity.js';
import { entity_candidate_index } from './entity_candidate_index.js';

const entity = (id: string, name: string, overrides: Partial<Entity> = {}): Entity => ({
    id,
    canonical_name: name,
    aliases: [],
    type: 'person',
    created_at: 0,
    updated_at: 0,
    world_ids: [],
    vector: null,
    metadata: {},
    drift_history: [],
    confidence: 1,
    ...overrides,
});

const mention = (name: string, overrides: Partial<EntityMention> = {}): EntityMention => ({ name, ...overrides });

test('candidates matches on shared name tokens and bigrams', () => {
    const index = new entity_candidate_index();
    index.add_entity(entity('e1', 'Alice Smith'));
    index.add_entity(entity('e2', 'Alice Jones'));
    index.add_entity(entity('e3', 'Zebra'));
    const hits = index.candidates(mention('Alice'));
    assert.deepEqual([...hits].sort(), ['e1', 'e2']);
});

test('aliases contribute additional name keys', () => {
    const index = new entity_candidate_index();
    index.add_entity(entity('e1', 'Robert', { aliases: ['Bob'] }));
    assert.deepEqual([...index.candidates(mention('Bob'))], ['e1']);
});

test('type constraint unions the requested type with unknown entities', () => {
    const index = new entity_candidate_index();
    index.add_entity(entity('person', 'Alice', { type: 'person' }));
    index.add_entity(entity('thing', 'Alice', { type: 'thing' }));
    index.add_entity(entity('unknown', 'Alice', { type: 'unknown' }));
    const hits = index.candidates(mention('Alice', { type: 'person' }));
    assert.deepEqual([...hits].sort(), ['person', 'unknown']);
});

test('metadata constraints intersect with the missing-metadata bucket', () => {
    const index = new entity_candidate_index();
    index.add_entity(entity('dom', 'Alice', { metadata: { domain: 'eng' } }));
    index.add_entity(entity('plain', 'Alice'));
    index.add_entity(entity('other', 'Alice', { metadata: { domain: 'ops' } }));
    index.add_entity(entity('thing', 'Alice', { type: 'thing', metadata: { domain: 'eng' } }));
    const hits = index.candidates(mention('Alice', { type: 'person', metadata: { domain: 'eng' } }));
    assert.deepEqual([...hits].sort(), ['dom', 'plain']);
});

test('constraint results still require a name-key match', () => {
    const index = new entity_candidate_index();
    index.add_entity(entity('match', 'Alice', { type: 'person' }));
    index.add_entity(entity('nomatch', 'Zebra', { type: 'person' }));
    const hits = index.candidates(mention('Alice', { type: 'person' }));
    assert.deepEqual([...hits], ['match']);
});

test('clear empties all buckets', () => {
    const index = new entity_candidate_index();
    index.add_entity(entity('e1', 'Alice'));
    index.clear();
    assert.equal(index.candidates(mention('Alice')).size, 0);
});
