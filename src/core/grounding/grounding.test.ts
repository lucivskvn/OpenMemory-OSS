import assert from 'node:assert/strict';
import test from 'node:test';
import {
    compute_grounding_score,
    default_grounding_weights,
    freshness_score,
    normalize_observation_count,
} from './grounding_score.js';
import { cosine_similarity, compute_resonance, temporal_overlap } from './resonance.js';
import { InMemoryWorldDB } from './worlddb_adapter.js';
import { create_exocortex_fact, GroundingLayer, type GroundedFact, type GroundedFactInput } from './exocortex.js';

const fact_input = (overrides: Partial<GroundedFactInput> = {}): GroundedFactInput => ({
    statement: 'the deploy window is friday',
    source: { id: 'src-1', kind: 'tool', reliability: 0.9 },
    ...overrides,
});

test('worlddb upsert/get/validate round-trips facts and search ranks token overlap', () => {
    const db = new InMemoryWorldDB(() => 1000);
    const a = create_exocortex_fact(fact_input({ ref: 'fact:a', observed_at: 900 }));
    const b = create_exocortex_fact(fact_input({ ref: 'fact:b', statement: 'unrelated zebra quota', observed_at: 900 }));
    db.upsert(a);
    db.upsert(b);
    assert.equal(db.get('fact:a')?.statement, 'the deploy window is friday');
    assert.equal(db.get('missing'), null);
    assert.equal(db.validate('fact:a'), true);
    assert.equal(db.validate('missing'), false);
    const hits = db.search('deploy window');
    assert.equal(hits[0].ref, 'fact:a');
    assert.ok(!hits.some((f) => f.ref === 'fact:b'));
});

test('worlddb upsert reports added then updated and expire/remove emit events', () => {
    const db = new InMemoryWorldDB(() => 100);
    const events: string[] = [];
    db.subscribe((e) => events.push(`${e.kind}:${e.ref}`));
    const fact = create_exocortex_fact(fact_input({ ref: 'fact:x' }));
    db.upsert(fact);
    db.upsert(fact);
    db.expire('fact:x', 200);
    assert.equal(db.get('fact:x')?.valid_to, 200);
    db.remove('fact:x', 300);
    assert.equal(db.get('fact:x'), null);
    db.remove('fact:x', 400);
    assert.deepEqual(events, ['added:fact:x', 'updated:fact:x', 'expired:fact:x', 'removed:fact:x']);
    db.expire('missing', 1);
});

test('worlddb snapshot/restore and checkpoint/commit/rollback isolate mutations', () => {
    const db = new InMemoryWorldDB(() => 0);
    const fact = create_exocortex_fact(fact_input({ ref: 'fact:s' }));
    db.upsert(fact);
    const snap = db.snapshot();
    snap.set('fact:evil', fact);
    assert.equal(db.get('fact:evil'), null);

    const cp = db.checkpoint();
    db.upsert(create_exocortex_fact(fact_input({ ref: 'fact:t' })));
    db.rollback(cp);
    assert.equal(db.get('fact:t'), null);
    assert.equal(db.get('fact:s')?.ref, 'fact:s');
    assert.throws(() => db.rollback(cp), /unknown checkpoint/);
    assert.throws(() => db.commit({ facts: new Map() }), /unknown checkpoint/);

    db.restore(snap);
    assert.equal(db.get('fact:s')?.ref, 'fact:s');
});

test('normalize_observation_count saturates toward 1', () => {
    assert.equal(normalize_observation_count(0), 0);
    assert.equal(normalize_observation_count(-5), 0);
    assert.ok(Math.abs(normalize_observation_count(3) - 0.5) < 1e-9);
    assert.ok(normalize_observation_count(1000) > 0.99);
});

test('freshness_score decays with age and penalizes expired facts', () => {
    const day = 86_400_000;
    const now = 100 * day;
    assert.equal(freshness_score(now, null, now), 1);
    const aged = freshness_score(now - 30 * day, null, now);
    assert.ok(aged > 0.3 && aged < 0.4);
    const expired = freshness_score(now - day, now, now);
    assert.ok(expired <= 0.2 + 1e-9);
    const future = freshness_score(now + day, null, now);
    assert.equal(future, 1);
});

test('compute_grounding_score weights signals, subtracts conflict, and explains itself', () => {
    const signals = { source_reliability: 1, freshness: 1, observation_count: 3, external_agreement: 1, conflict: 0 };
    const trace = compute_grounding_score('m1', 'f1', signals, default_grounding_weights, 42);
    const max_linear = 0.3 + 0.25 + 0.15 * 0.5 + 0.3;
    assert.ok(Math.abs(trace.linear - max_linear) < 1e-9);
    assert.ok(trace.grounding_score > 0.5);
    assert.equal(trace.memory_id, 'm1');
    assert.equal(trace.fact_ref, 'f1');
    assert.equal(trace.at, 42);
    assert.equal(trace.explanation.length, 6);

    const conflicted = compute_grounding_score('m1', 'f1', { ...signals, conflict: 1 });
    assert.ok(conflicted.linear < trace.linear);
    assert.ok(conflicted.grounding_score < trace.grounding_score);
});

test('cosine_similarity handles null, mismatched, and zero vectors as neutral 0.5', () => {
    assert.equal(cosine_similarity(null, [1]), 0.5);
    assert.equal(cosine_similarity([1, 2], [1]), 0.5);
    assert.equal(cosine_similarity([0, 0], [1, 1]), 0.5);
    assert.equal(cosine_similarity([1, 0], [1, 0]), 1);
    assert.equal(cosine_similarity([1, 0], [-1, 0]), 0);
    assert.equal(cosine_similarity([2, 0], [1, 0]), 1);
});

test('temporal_overlap treats open ends as infinite and requires strict intersection', () => {
    assert.equal(temporal_overlap(0, 10, 20, 30), 0);
    assert.equal(temporal_overlap(0, 10, 10, 20), 0);
    assert.equal(temporal_overlap(0, null, 5, null), 1);
    const partial = temporal_overlap(0, 10, 5, 15);
    assert.ok(partial > 0 && partial < 1);
    assert.equal(temporal_overlap(5, 5, 0, 10), 0);
});

test('compute_resonance multiplies clamped components', () => {
    assert.equal(compute_resonance({ semantic_similarity: 1, grounding_score: 1, temporal_overlap: 1, relation_weight: 1 }), 1);
    assert.equal(compute_resonance({ semantic_similarity: 2, grounding_score: 1, temporal_overlap: 1, relation_weight: 1 }), 1);
    assert.equal(compute_resonance({ semantic_similarity: 0.5, grounding_score: 0.5, temporal_overlap: 0.5, relation_weight: 0.5 }), 0.0625);
    assert.equal(compute_resonance({ semantic_similarity: -1, grounding_score: 1, temporal_overlap: 1, relation_weight: 1 }), 0);
});

test('create_exocortex_fact derives refs, defaults, and preserves overrides', () => {
    const a = create_exocortex_fact(fact_input({ statement: 'fact alpha' }));
    const b = create_exocortex_fact(fact_input({ statement: 'fact beta' }));
    assert.notEqual(a.ref, b.ref);
    assert.ok(a.ref.startsWith('fact:'));
    assert.equal(a.observation_count, 1);
    assert.equal(a.valid_to, null);
    assert.deepEqual(a.metadata, {});
    const pinned = create_exocortex_fact(fact_input({ ref: 'fact:pinned', observed_at: 7, valid_from: 3, observation_count: 9, metadata: { k: 1 } }));
    assert.equal(pinned.ref, 'fact:pinned');
    assert.equal(pinned.observed_at, 7);
    assert.equal(pinned.valid_from, 3);
    assert.equal(pinned.observation_count, 9);
});

const grounded_fact = (ref: string, statement: string, reliability = 0.9): GroundedFact =>
    create_exocortex_fact(fact_input({ ref, statement, source: { id: ref, kind: 'tool', reliability } }));

test('GroundingLayer computes and stores traces, adjusting confidence around base', () => {
    const layer = new GroundingLayer({ now: 1000, grounding_threshold: 0.5 });
    const fact = grounded_fact('fact:g', 'deploy on friday');
    layer.worlddb.upsert(fact);
    const memory = layer.add_memory({ id: 'm1', zone: 'exocortex', statement: 'ship it friday', vector: [1, 0], confidence: 0.5 });
    assert.equal(memory.grounding_score, 0);
    const trace = layer.ground_memory_to_fact('m1', 'fact:g');
    assert.equal(trace.fact_ref, 'fact:g');
    assert.ok(trace.grounding_score > 0);
    assert.equal(layer.grounding_trace_for('m1')?.fact_ref, 'fact:g');
    const expected = Math.min(1, Math.max(0, 0.5 + 0.4 * (trace.grounding_score - 0.5)));
    assert.ok(Math.abs(layer.get_memory('m1')!.confidence - expected) < 1e-9);
    assert.throws(() => layer.ground_memory_to_fact('missing', 'fact:g'), /memory not found/);
    assert.throws(() => layer.ground_memory_to_fact('m1', 'fact:nope'), /unknown fact/);
});

test('GroundingLayer recomputes grounding on world updates and drops removed facts', () => {
    const layer = new GroundingLayer({ now: 1000 });
    const fact = grounded_fact('fact:u', 'status is green');
    layer.worlddb.upsert(fact);
    layer.add_memory({ id: 'm1', zone: 'exocortex', statement: 'green status', requires_grounding: true });
    layer.ground_memory_to_fact('m1', 'fact:u');
    assert.equal(layer.validate_grounding_requirement('m1'), true);
    assert.equal(layer.find_grounded_memories().length, 1);

    const updated = layer.recompute_grounding_on_world_update({ ref: 'fact:u', kind: 'updated', fact: { ...fact, observation_count: 30 }, at: 2000 });
    assert.deepEqual(updated.affected, ['m1']);
    assert.equal(updated.traces.length, 1);

    const removed = layer.recompute_grounding_on_world_update({ ref: 'fact:u', kind: 'removed', fact: null, at: 3000 });
    assert.deepEqual(removed.affected, ['m1']);
    assert.equal(layer.get_memory('m1')!.grounding_score, 0);
    assert.equal(layer.find_grounded_memories().length, 0);
    assert.equal(layer.validate_grounding_requirement('m1'), false);
});

test('find_grounded_memories honours min_score and requires live worlddb refs', () => {
    const layer = new GroundingLayer({ now: 1000 });
    const fact = grounded_fact('fact:f', 'quarterly plan approved');
    layer.worlddb.upsert(fact);
    layer.add_memory({ id: 'm1', zone: 'exocortex', statement: 'plan approved' });
    layer.ground_memory_to_fact('m1', 'fact:f');
    layer.worlddb.remove('fact:f', 1500);
    assert.equal(layer.find_grounded_memories({ min_score: 0 }).length, 0);
});
