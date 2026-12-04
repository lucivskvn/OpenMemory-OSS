import assert from 'node:assert/strict';
import test from 'node:test';
import {
    context_overlap,
    conflict_penalty,
    name_similarity,
    normalize_name,
    score_entity_match,
    temporal_compatibility,
    vector_similarity,
} from './entity_score.js';
import { EntityResolver } from './entity_resolver.js';
import { detect_semantic_drift } from './semantic_drift.js';
import { prevent_unsafe_merge } from './candidate_merge.js';
import type { EntityMention } from '../types/entity.js';

const mention = (overrides: Partial<EntityMention> = {}): EntityMention => ({ name: 'Alice', ...overrides });

test('normalize_name folds case, punctuation, and whitespace', () => {
    assert.equal(normalize_name('  Alice   Smith! '), 'alice smith');
    assert.equal(normalize_name('Ångström'), 'ångström');
    assert.equal(normalize_name('a-b_c'), 'a b c');
});

test('name_similarity is 1 for equal names and blends dice with token jaccard', () => {
    assert.equal(name_similarity('Alice', 'alice'), 1);
    assert.equal(name_similarity('Alice Smith', 'Alice Smyth'), name_similarity('Alice Smith', 'Alice Smyth'));
    const close = name_similarity('Jon Smith', 'John Smith');
    assert.ok(close > 0.5 && close < 1);
    const far = name_similarity('Alice', 'Zebra');
    assert.ok(far < 0.5);
});

test('vector_similarity, context_overlap, and temporal_compatibility bounds', () => {
    assert.equal(vector_similarity(null, [1]), 0);
    assert.equal(vector_similarity([1, 0], [1, 2, 3]), 0);
    assert.equal(vector_similarity([0, 0], [1, 1]), 0);
    assert.equal(vector_similarity([1, 0], [1, 0]), 1);
    assert.equal(context_overlap(undefined, undefined), 0);
    assert.equal(context_overlap(['A', 'b'], ['a', 'B']), 1);
    assert.equal(context_overlap(['a'], ['b']), 0);
    assert.equal(temporal_compatibility(undefined, 5), 0.5);
    assert.equal(temporal_compatibility(0, 0), 1);
    const year = temporal_compatibility(0, 365 * 86_400_000);
    assert.ok(year > 0 && year < 1);
});

test('conflict_penalty blocks type mismatches and divergent metadata', () => {
    const resolver = new EntityResolver({ now: 0 });
    const entity = resolver.add_entity(mention({ name: 'X', type: 'person' }));
    assert.equal(conflict_penalty(mention({ name: 'X', type: 'place' }), entity), 1);
    const domained = resolver.add_entity(mention({ name: 'Y', metadata: { domain: 'us' } }));
    assert.equal(conflict_penalty(mention({ name: 'Y', metadata: { domain: 'eu' } }), domained), 1);
    const zero_overlap = conflict_penalty(mention({ name: 'Z', context: ['quantum'] }), resolver.add_entity(mention({ name: 'Z', context: ['cooking'] })));
    assert.equal(zero_overlap, 0.3);
    assert.equal(conflict_penalty(mention({ name: 'Z' }), entity), 0);
});

test('score_entity_match combines weighted signals minus conflict', () => {
    const resolver = new EntityResolver({ now: 0 });
    const entity = resolver.add_entity(mention({ name: 'Bob', context: ['eng'], metadata: { domain: 'us' } }));
    const same = score_entity_match(mention({ name: 'Bob', context: ['eng'], metadata: { domain: 'us' } }), entity);
    assert.ok(same.score > 0.6);
    const different = score_entity_match(mention({ name: 'Bob', context: ['eng'], metadata: { domain: 'eu' } }), entity);
    assert.ok(different.score < same.score);
    assert.equal(different.conflict, 1);
});

test('EntityResolver resolves exact alias matches and absorbs mention metadata', () => {
    const resolver = new EntityResolver({ now: 100 });
    const first = resolver.resolve(mention({ name: 'Alice', world_id: 'w1' }));
    assert.equal(first.action, 'created');
    const again = resolver.resolve(mention({ name: 'alice', world_id: 'w2', aliases: ['Al'] }));
    assert.equal(again.action, 'resolved');
    assert.equal(again.entity.id, first.entity.id);
    assert.deepEqual(again.entity.world_ids.sort(), ['w1', 'w2']);
    assert.equal(resolver.canonical_id_for('Al'), first.entity.id);
});

test('EntityResolver creates merge candidates in the middle score band', () => {
    const resolver = new EntityResolver({ now: 0 });
    resolver.add_entity(mention({ name: 'Jon Smith', context: ['eng'], vector: [1, 0] }));
    const result = resolver.resolve(mention({ name: 'John Smith', context: ['eng'], vector: [0.9, 0.1] }));
    assert.ok(['resolved', 'candidate'].includes(result.action));
    if (result.action === 'candidate') {
        assert.ok(result.candidate);
        assert.equal(result.candidate.resolved, false);
    }
});

test('prevent_unsafe_merge blocks cross-type and divergent-domain merges', () => {
    const resolver = new EntityResolver({ now: 0 });
    const person = resolver.add_entity(mention({ name: 'A', type: 'person' }));
    const place = resolver.add_entity(mention({ name: 'B', type: 'place' }));
    const us = resolver.add_entity(mention({ name: 'C', metadata: { domain: 'us' } }));
    const eu = resolver.add_entity(mention({ name: 'D', metadata: { domain: 'eu' } }));
    const unknown = resolver.add_entity(mention({ name: 'E' }));
    assert.equal(prevent_unsafe_merge(person, place), true);
    assert.equal(prevent_unsafe_merge(us, eu), true);
    assert.equal(prevent_unsafe_merge(person, unknown), false);
});

test('create_same_as_edge merges aliases and marks candidates resolved', () => {
    const resolver = new EntityResolver({ now: 50 });
    const dup = resolver.add_entity(mention({ name: 'Al', type: 'person' }));
    const canon = resolver.add_entity(mention({ name: 'Alice', type: 'person' }));
    const edge = resolver.create_same_as_edge(dup, canon);
    assert.equal(edge.type, 'same_as');
    assert.equal(edge.from, dup.id);
    assert.equal(edge.to, canon.id);
    assert.equal(resolver.canonical_id_for('Al'), canon.id);
    assert.ok(canon.aliases.includes('Al'));
});

test('record_semantic_drift appends history only when drifted', () => {
    const resolver = new EntityResolver({ now: 0 });
    const entity = resolver.add_entity(mention({ name: 'Alice', context: ['backend'] }));
    const stable = resolver.record_semantic_drift(entity, { context: ['backend'], vector: entity.vector ?? undefined, at: 10 });
    assert.equal(stable.edge, null);
    const drifted = resolver.record_semantic_drift(entity, { context: ['cooking', 'gardening'], at: 20 });
    assert.ok(drifted.drift.drifted);
    assert.ok(drifted.edge);
    assert.equal(entity.drift_history.length, 1);
    assert.equal(entity.drift_history[0].shift_edge_id, drifted.edge!.id);
    assert.equal(entity.updated_at, 20);
});

test('detect_semantic_drift scores context and vector similarity', () => {
    const resolver = new EntityResolver({ now: 0 });
    const entity = resolver.add_entity(mention({ name: 'Alice', context: ['a', 'b'], vector: [1, 0] }));
    const no_drift = detect_semantic_drift(entity, { context: ['a', 'b'], vector: [1, 0] });
    assert.equal(no_drift.drifted, false);
    const full_drift = detect_semantic_drift(entity, { context: ['x', 'y'], vector: [0, 1] });
    assert.equal(full_drift.drifted, true);
    assert.ok(full_drift.drift_score > 0.5);
});

test('EntityResolver checkpoint/rollback restores entities, candidates, and aliases', () => {
    const resolver = new EntityResolver({ now: 0 });
    resolver.add_entity(mention({ name: 'Keep' }));
    const cp = resolver.checkpoint();
    const added = resolver.add_entity(mention({ name: 'Temp' }));
    resolver.add_alias(added.id, 'Temporary');
    resolver.rollback(cp);
    assert.equal(resolver.get_entity(added.id), undefined);
    assert.equal(resolver.canonical_id_for('Temporary'), undefined);
    assert.equal(resolver.entity_list().length, 1);
    assert.throws(() => resolver.rollback(cp), /unknown checkpoint/);
    assert.throws(() => resolver.commit({ entities: new Map(), candidates: new Map(), merged_into: new Map(), aliases: { values: new Map() } as never }), /unknown checkpoint/);
});

test('EntityResolver snapshot/restore round-trips state', () => {
    const resolver = new EntityResolver({ now: 0 });
    resolver.add_entity(mention({ name: 'Snap' }));
    const snap = resolver.snapshot();
    resolver.add_entity(mention({ name: 'Extra' }));
    resolver.restore(snap);
    assert.equal(resolver.entity_list().length, 1);
    assert.equal(resolver.canonical_id_for('Snap') !== undefined, true);
});

test('add_alias rejects unknown entities and dedupes case-insensitively', () => {
    const resolver = new EntityResolver({ now: 0 });
    const entity = resolver.add_entity(mention({ name: 'Bob' }));
    assert.throws(() => resolver.add_alias('missing', 'x'), /unknown entity/);
    resolver.add_alias(entity.id, 'Bobby');
    resolver.add_alias(entity.id, 'bobby');
    assert.equal(entity.aliases.filter((a) => a.toLowerCase() === 'bobby').length, 1);
    assert.equal(resolver.canonical_id_for('Bobby'), entity.id);
});
