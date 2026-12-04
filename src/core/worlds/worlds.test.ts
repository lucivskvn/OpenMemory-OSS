import assert from 'node:assert/strict';
import test from 'node:test';
import { resolve_world_contracts } from './world_contracts.js';
import { average_vectors, normalize_vector, ontology_to_vector, scale_add, text_to_vector, zeros } from './world_embedding.js';
import { compose_world_embedding, default_world_embedding_weights, type WorldVectorSources } from './world_composer.js';
import { empty_ontology, type World } from '../types/world.js';
import type { Contract } from '../types/contract.js';

const world = (overrides: Partial<World> = {}): World => ({
    id: 'w1',
    name: 'world',
    parent_world_id: null,
    scope_path: [],
    ontology: empty_ontology(),
    contracts: {},
    zone: 'endocortex',
    child_world_ids: [],
    node_refs: [],
    edge_refs: [],
    world_vector: null,
    content_hash: 'h',
    created_at: 0,
    updated_at: 0,
    metadata: {},
    ...overrides,
});

test('zeros, scale_add, and normalize_vector behave on edge cases', () => {
    assert.deepEqual(zeros(3), [0, 0, 0]);
    const acc = [1, 2, 3];
    scale_add(acc, [1, 1, 1], 2);
    assert.deepEqual(acc, [3, 4, 5]);
    scale_add(acc, [1], 10);
    assert.deepEqual(acc, [13, 4, 5]);
    assert.deepEqual(normalize_vector([3, 4]), [0.6, 0.8]);
    assert.deepEqual(normalize_vector([0, 0]), [0, 0]);
});

test('average_vectors returns null for empty input and means otherwise', () => {
    assert.equal(average_vectors([], 4), null);
    assert.deepEqual(average_vectors([[1, 3], [3, 5]], 2), [2, 4]);
    assert.deepEqual(average_vectors([[1, 2, 3]], 2), [1, 2]);
});

test('text_to_vector is deterministic, normalized, and sensitive to tokens', () => {
    const a = text_to_vector('deploy friday window', 16);
    const b = text_to_vector('deploy friday window', 16);
    const c = text_to_vector('completely different words', 16);
    assert.deepEqual(a, b);
    const norm = Math.sqrt(a.reduce((s, v) => s + v * v, 0));
    assert.ok(Math.abs(norm - 1) < 1e-9 || a.every((v) => v === 0));
    assert.notDeepEqual(a, c);
    assert.equal(text_to_vector('', 8).every((v) => v === 0), true);
    assert.equal(text_to_vector('same', 0).length, 0);
});

test('ontology_to_vector embeds types and terms', () => {
    const v1 = ontology_to_vector({ types: ['animal'], terms: ['cat'] }, 8);
    const v2 = ontology_to_vector({ types: [], terms: [] }, 8);
    assert.notDeepEqual(v1, v2);
    assert.equal(v1.length, 8);
});

test('resolve_world_contracts merges chain contracts over the base', () => {
    const base = { use_for_reasoning: false } as unknown as Contract;
    const parent = world({ contracts: { privacy_level: 'sensitive' } as Partial<Contract> });
    const child = world({ contracts: { requires_grounding: true } as Partial<Contract> });
    const merged = resolve_world_contracts([parent, child], base);
    assert.equal(merged.use_for_reasoning, false);
    assert.equal(merged.privacy_level, 'sensitive');
    assert.equal(merged.requires_grounding, true);
    const later_wins = resolve_world_contracts([
        world({ contracts: { privacy_level: 'secret' } as Partial<Contract> }),
        world({ contracts: { privacy_level: 'public' } as Partial<Contract> }),
    ]);
    assert.equal(later_wins.privacy_level, 'public');
});

test('compose_world_embedding blends node, child, relation, grounding, and ontology vectors', () => {
    const dim = 8;
    const sources: WorldVectorSources = {
        dim,
        node_vector: (id) => (id === 'n1' ? [1, 0, 0, 0, 0, 0, 0, 0] : null),
        child_world_vector: (id) => (id === 'c1' ? [0, 1, 0, 0, 0, 0, 0, 0] : null),
        relation_vector: () => [0, 0, 1, 0, 0, 0, 0, 0],
        grounding_vector: () => [0, 0, 0, 1, 0, 0, 0, 0],
    };
    const w = world({
        node_refs: ['n1', 'missing'],
        child_world_ids: ['c1'],
        edge_refs: ['e1'],
        ontology: { types: ['t'], terms: ['x'] },
    });
    const vec = compose_world_embedding(w, sources);
    assert.equal(vec.length, dim);
    const norm = Math.sqrt(vec.reduce((s, v) => s + v * v, 0));
    assert.ok(Math.abs(norm - 1) < 1e-9);
    assert.ok(vec[0] > 0 && vec[1] > 0 && vec[2] > 0 && vec[3] > 0);

    const weights = { ...default_world_embedding_weights, node: 1, child_world: 0, relation: 0, grounding: 0, ontology: 0 };
    const node_only = compose_world_embedding(w, sources, weights);
    assert.deepEqual(node_only[0] > 0 ? [node_only[0] > 0, node_only[1] === 0] : null, [true, true]);
});

test('compose_world_embedding tolerates missing sources and empty worlds', () => {
    const dim = 4;
    const empty = world();
    const vec = compose_world_embedding(empty, { dim, node_vector: () => null, child_world_vector: () => null });
    assert.equal(vec.length, dim);
    const sparse: WorldVectorSources = { dim, node_vector: () => [1, 0, 0, 0], child_world_vector: () => null };
    const w = world({ node_refs: ['n'] });
    const out = compose_world_embedding(w, sparse);
    assert.ok(out[0] !== 0 || out.some((v) => v !== 0));
});
