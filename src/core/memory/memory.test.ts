import assert from 'node:assert/strict';
import test from 'node:test';
import { WorkingMemory } from './working_memory.js';
import type { MemoryEvent } from '../engine/perception_parser.js';
import { create_hydro_edge, create_hydro_node, deep_freeze, DurableGraph } from './durable_graph.js';
import { build_procedure_memory } from './procedure_builder.js';
import { build_reflection_memory } from './reflection_builder.js';
import { default_contract, type Contract } from '../types/contract.js';
import { empty_facets } from '../types/facets.js';
import { default_node_state } from '../types/node_state.js';
import type { HydroNode } from '../types/hydro_node.js';
import type { Provenance } from '../types/provenance.js';
import type { ConsolidationPattern, ConsolidationSignals } from './pattern_detector.js';

const provenance: Provenance = { created_by: 'test', extraction_method: 'manual', source_trace: [] } as Provenance;

const event = (text: string): MemoryEvent => ({ user_id: 'u1', text });

const node_input = (statement: string, observed_at = 0) => ({
    content: { raw: statement, canonical: statement.toLowerCase(), summary: statement },
    facets: empty_facets(),
    world: { world_id: 'w', parent_world_id: null, zone: 'endocortex' as const, scope_path: [] },
    temporal: { valid_from: 0, valid_to: null, observed_at, recorded_at: 0, superseded_at: null },
    contract: default_contract(),
    grounding: { worlddb_ref: null, source_ids: [], grounding_score: 0 },
    state: default_node_state(),
    vectors: { semantic: null, type_vector: null, world_vector: null },
    provenance,
});

const pattern = (kind: ConsolidationPattern['kind'], sources: HydroNode[]): ConsolidationPattern => ({
    id: `pat:${kind}`,
    kind,
    sources,
    statement: 'repeated outcome',
    signals: { repetition: 3, salience: 0.5, grounding: 0.5, utility: 0.5, confidence: 0.6, contradiction: 0, noise: 0, score: 0.7 } satisfies ConsolidationSignals,
    fact: null,
});

test('WorkingMemory evicts oldest beyond capacity and isolates snapshots', () => {
    const wm = new WorkingMemory(3);
    wm.push(event('one'), 1);
    wm.push(event('two'), 2);
    wm.push(event('three'), 3);
    wm.push(event('four'), 4);
    assert.equal(wm.size, 3);
    assert.deepEqual(wm.recent().map((e) => e.event.text), ['two', 'three', 'four']);
    const first = wm.recent()[0];
    assert.notEqual(first.sequence, 0);
    const snap = wm.snapshot();
    wm.push(event('five'), 5);
    assert.equal(snap.entries.length, 3);
    assert.equal(wm.size, 3);
    wm.restore(snap);
    assert.deepEqual(wm.recent().map((e) => e.event.text), ['two', 'three', 'four']);
});

test('WorkingMemory checkpoint/rollback restores sequence and entries', () => {
    const wm = new WorkingMemory(10);
    wm.push(event('a'), 1);
    const cp = wm.checkpoint();
    wm.push(event('b'), 2);
    wm.rollback(cp);
    assert.equal(wm.size, 1);
    const next = wm.push(event('c'), 3);
    assert.equal(next.sequence, 2);
    assert.throws(() => new WorkingMemory(0), /capacity must be positive/);
    assert.throws(() => new WorkingMemory(1.5), /capacity must be positive/);
});

test('deep_freeze freezes nested structures and is idempotent', () => {
    const obj = { a: { b: [1, 2] } };
    deep_freeze(obj);
    assert.ok(Object.isFrozen(obj));
    assert.ok(Object.isFrozen(obj.a));
    assert.ok(Object.isFrozen(obj.a.b));
    assert.equal(deep_freeze(null), null);
    assert.equal(deep_freeze(5), 5);
});

test('create_hydro_node derives id and content hash deterministically', () => {
    const a = create_hydro_node(node_input('hello world'));
    const b = create_hydro_node(node_input('hello world'));
    assert.equal(a.id, b.id);
    assert.ok(a.id.startsWith('node:'));
    assert.equal(a.content_hash.length, 64);
    const custom = create_hydro_node({ ...node_input('x'), id: 'custom:id' });
    assert.equal(custom.id, 'custom:id');
    assert.throws(() => { (a.content as { raw: string }).raw = 'mutated'; }, TypeError);
});

test('DurableGraph dedupes identical nodes and rejects identity rewrites', () => {
    const graph = new DurableGraph();
    const node = create_hydro_node(node_input('fact one'));
    const first = graph.add_node(node);
    const second = graph.add_node(node);
    assert.equal(first, second);
    assert.equal(graph.node_count(), 1);
    assert.equal(graph.revision, 1);
    const same_id_different_content = create_hydro_node({ ...node_input('different content'), id: node.id });
    assert.notEqual(same_id_different_content.content_hash, node.content_hash);
    assert.throws(() => graph.add_node(same_id_different_content), /refusing to overwrite/);
    const forged = { ...node, content_hash: 'f'.repeat(64) };
    assert.throws(() => graph.add_node(forged), /content hash does not verify/);
});

test('DurableGraph apply_node_version allows envelope changes but not identity', () => {
    const graph = new DurableGraph();
    const node = create_hydro_node(node_input('versioned'));
    graph.add_node(node);
    const bumped = { ...node, state: { ...node.state, confidence: 0.9 } };
    graph.apply_node_version(bumped);
    assert.equal(graph.get_node(node.id)?.state.confidence, 0.9);
    const identity_change = create_hydro_node({ ...node_input('other content'), id: node.id });
    assert.throws(() => graph.apply_node_version(identity_change), /refusing identity change/);
});

test('DurableGraph edges are immutable and checkpoints roll back node and edge writes', () => {
    const graph = new DurableGraph();
    const a = graph.add_node(create_hydro_node(node_input('a')));
    const b = graph.add_node(create_hydro_node(node_input('b')));
    const edge = create_hydro_edge({
        from: a.id, to: b.id, type: 'refers_to', confidence: 0.9, weight: 1,
        temporal: { valid_from: 0, valid_to: null, observed_at: 0, recorded_at: 0 },
        handler: { handler: null, params: {} },
        provenance,
    });
    const e1 = graph.add_edge(edge);
    assert.equal(graph.add_edge(edge), e1);
    assert.equal(graph.edge_count(), 1);
    assert.throws(() => graph.add_edge({ ...edge, type: 'supports' }), /refusing to overwrite immutable edge/);

    const cp = graph.checkpoint();
    const c = graph.add_node(create_hydro_node(node_input('c')));
    graph.rollback(cp);
    assert.equal(graph.has_node(c.id), false);
    assert.equal(graph.node_count(), 2);
    assert.throws(() => graph.rollback(cp), /unknown checkpoint/);
    assert.equal(graph.merkle_root().length, 64);
    assert.equal(graph.verify_integrity(), true);
});

test('DurableGraph snapshot/restore replaces all state', () => {
    const graph = new DurableGraph();
    graph.add_node(create_hydro_node(node_input('only')));
    const snap = graph.snapshot();
    graph.add_node(create_hydro_node(node_input('extra')));
    assert.equal(graph.node_count(), 2);
    graph.restore(snap);
    assert.equal(graph.node_count(), 1);
});

test('build_procedure_memory requires procedural patterns and boosts confidence', () => {
    const older = create_hydro_node(node_input('old outcome', 10));
    const newer = create_hydro_node(node_input('new outcome', 20));
    const proc = pattern('procedural', [older, newer]);
    const node = build_procedure_memory(proc, {
        now: 100,
        contract: default_contract(),
        provenance,
        vector: [0.1, 0.2],
    });
    assert.ok(node.content.raw.includes('Procedure learned'));
    assert.equal(node.temporal.observed_at, 20);
    assert.equal(node.temporal.recorded_at, 100);
    assert.equal(node.state.confidence, Math.min(1, 0.6 + 0.1));
    assert.equal(node.state.salience, Math.min(1, 0.5 + 0.1));
    assert.deepEqual(node.vectors.semantic, [0.1, 0.2]);
    assert.throws(() => build_procedure_memory(pattern('semantic', [older]), {
        now: 0, contract: default_contract(), provenance, vector: null,
    }), /requires a procedural pattern/);
});

test('build_reflection_memory frames conflicts and disables reasoning use', () => {
    const a = create_hydro_node(node_input('claim alpha', 10));
    const b = create_hydro_node(node_input('claim beta', 30));
    const refl = pattern('reflection', [a, b]);
    const node = build_reflection_memory(refl, {
        now: 100,
        contract: default_contract(),
        provenance,
        vector: null,
    });
    assert.ok(node.content.raw.includes('Reflection:'));
    assert.ok(node.content.raw.includes('conflicts with'));
    assert.equal(node.contract.use_for_reasoning, false);
    assert.equal(node.contract.use_for_prediction, false);
    assert.equal(node.state.salience, Math.min(1, 0.5 + 0.2));
    assert.equal(node.temporal.observed_at, 30);
    assert.throws(() => build_reflection_memory(pattern('semantic', [a]), {
        now: 0, contract: default_contract() as Contract, provenance, vector: null,
    }), /requires a reflection pattern/);
});
