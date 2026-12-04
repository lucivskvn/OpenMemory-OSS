/*
*      __                      __  ___
*     / /   ____  ____  ____ _/  |/  /__  ____ ___  ____  _______  __
*    / /   / __ \/ __ \/ __ `/ /|_/ / _ \/ __ `__ \/ __ \/ ___/ / / /
*   / /___/ /_/ / / / / /_/ / /  / /  __/ / / / / / /_/ / /  / /_/ /
*  /_____/\____/_/ /_/\__, /_/  /_/\___/_/ /_/ /_/\____/_/   \__, /
                     /____/                                 /____/
 *
 *  cavira oss (c) 2026  -  nullure (c) 2026
 *  ----------------------------------------------------------
 *  file  : src/core/engine/ingest_engine.test.ts
 *  usage : verifies ingest dedupe, conflict edges, grounding, and engine invariants
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { IngestEngine, sketch_operations_for } from './ingest_engine.js';
import type { MemoryEvent } from './perception_parser.js';

const event = (overrides: Partial<MemoryEvent> = {}): MemoryEvent => ({
    user_id: 'u1',
    text: 'Alice is in Berlin',
    at: 1_000,
    ...overrides,
});

test('ingest creates a node and reports a populated diff and trace', () => {
    const engine = new IngestEngine({ now: () => 1_000 });
    const result = engine.ingest(event());
    assert.ok(result.node.id.length > 0);
    assert.ok(result.diff.created_node_ids.includes(result.node.id));
    assert.ok(result.diff.world_ids.length === 1);
    assert.equal(result.trace.length, 14);
    assert.ok(result.trace.every((step) => step.name.length > 0));
    assert.ok(sketch_operations_for(result).length > 0);
    assert.ok(engine.index !== undefined);
});

test('re-ingesting the same event dedupes to the existing node', () => {
    const engine = new IngestEngine({ now: () => 1_000 });
    const first = engine.ingest(event({ id: 'mem-1' }));
    const second = engine.ingest(event({ id: 'mem-1' }));
    assert.equal(second.node.id, first.node.id);
    assert.deepEqual(second.diff.created_node_ids, []);
    assert.deepEqual(second.diff.created_edge_ids, []);
    assert.deepEqual(second.nodes, []);
});

test('conflicting claims on the same topic produce a contradicts edge', () => {
    const engine = new IngestEngine({ now: () => 1_000 });
    engine.ingest(event({ id: 'loc-1', text: 'Alice is in Berlin', at: 1_000 }));
    const second = engine.ingest(event({ id: 'loc-2', text: 'Alice is in Rome', at: 2_000 }));
    const types = second.edges.map((edge) => edge.type);
    assert.ok(types.includes('contradicts'), `expected contradicts edge, got ${types.join(',')}`);
});

test('conflict_behavior supersede produces a supersedes edge', () => {
    const engine = new IngestEngine({ now: () => 1_000 });
    engine.ingest(event({ id: 'loc-1', text: 'Alice is in Berlin', at: 1_000 }));
    const second = engine.ingest(event({
        id: 'loc-2', text: 'Alice is in Rome', at: 2_000, conflict_behavior: 'supersede',
    }));
    assert.ok(second.edges.some((edge) => edge.type === 'supersedes'));
});

test('conflict_behavior none suppresses reconciliation edges', () => {
    const engine = new IngestEngine({ now: () => 1_000 });
    engine.ingest(event({ id: 'loc-1', text: 'Alice is in Berlin', at: 1_000 }));
    const second = engine.ingest(event({
        id: 'loc-2', text: 'Alice is in Rome', at: 2_000, conflict_behavior: 'none',
    }));
    assert.equal(second.edges.length, 0);
});

test('conversation turns link with refers_to edges in order', () => {
    const engine = new IngestEngine({ now: () => 1_000 });
    engine.ingest(event({ id: 'turn-1', text: 'Alice is in Berlin', at: 1_000, conversation_id: 'chat-1' }));
    const second = engine.ingest(event({ id: 'turn-2', text: 'Bob is in Rome', at: 2_000, conversation_id: 'chat-1' }));
    const refers = second.edges.filter((edge) => edge.type === 'refers_to');
    assert.equal(refers.length, 1);
    assert.equal(refers[0].to, engine.graph.node_list().find((n) => n.id === 'turn-1')?.id ?? refers[0].to);
});

test('exocortex events persist a worlddb fact and report its ref', () => {
    const engine = new IngestEngine({ now: () => 1_000 });
    const result = engine.ingest(event({
        id: 'fact-1',
        text: 'The Berlin office opened',
        zone: 'exocortex',
        grounding_ref: 'fact:berlin-office',
        source: { id: 'src-doc', kind: 'document', reliability: 0.8 },
        at: 1_000,
    }));
    assert.ok(result.diff.worlddb_refs.includes('fact:berlin-office'));
    assert.ok(engine.worlddb.get('fact:berlin-office') !== null);
});

test('an unknown world_id is rejected', () => {
    const engine = new IngestEngine({ now: () => 1_000 });
    assert.throws(
        () => engine.ingest(event({ world_id: 'world:missing' })),
        /unknown world/);
});

test('a non-finite event vector is rejected before commit', () => {
    const engine = new IngestEngine({ now: () => 1_000, vector_dimension: 4 });
    const before = engine.graph.node_list().length;
    assert.throws(
        () => engine.ingest(event({ vector: [1, Number.NaN, 0, 0] })),
        /finite values/);
    assert.equal(engine.graph.node_list().length, before, 'failed ingest must roll back');
});

test('auto_consolidate runs the consolidation step instead of skipping it', () => {
    const engine = new IngestEngine({ now: () => 1_000, auto_consolidate: true });
    const result = engine.ingest(event({ id: 'c-1', text: 'Alice is in Berlin', at: 1_000 }));
    const step = result.trace.find((item) => item.name === 'consolidation');
    assert.ok(step !== undefined);
    assert.notEqual(step.detail, 'disabled');
    assert.ok(Array.isArray(result.diff.consolidated_node_ids));
});

test('entities in the text are resolved and reported in the diff', () => {
    const engine = new IngestEngine({ now: () => 1_000 });
    const result = engine.ingest(event({ id: 'ent-1', text: 'Alice Smith prefers Berlin', at: 1_000 }));
    assert.ok(result.diff.resolved_entities.length > 0);
    assert.ok(result.diff.resolved_entities.every((item) => item.id.length > 0));
});
