/*
*      __                      __  ___
*     / /   ____  ____  ____ _/  |/  /__  ____ ___  ____  _______  __
*    / /   / __ \/ __ \/ __ `/ /|_/ / _ \/ __ `__ \/ __ \/ ___/ / / /
*   / /___/ /_/ / / / / /_/ / /  / /  __/ / / / / / /_/ / /  / /_/ /
*  /_____/\____/_/ /_/\__, /_/  /_/\___/_/ /_/ /_/ /____/_/   \__, /
                     /____/                                 /____/
 *
 *  cavira oss (c) 2026  -  nullure (c) 2026
 *  ----------------------------------------------------------
 *  file  : src/core/memory/reconsolidation.test.ts
 *  usage : verifies reconsolidation views: supersession chains, contradiction status, grounding checks
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { create_exocortex_fact } from '../grounding/exocortex.js';
import { InMemoryWorldDB } from '../grounding/worlddb_adapter.js';
import type { GroundingSource } from '../grounding/types.js';
import { create_hydro_edge, create_hydro_node } from './durable_graph.js';
import { default_contract } from '../types/contract.js';
import { empty_facets } from '../types/facets.js';
import type { HydroNode } from '../types/hydro_node.js';
import { default_node_state } from '../types/node_state.js';
import type { Contradiction } from '../types/contradiction.js';
import type { Provenance } from '../types/provenance.js';
import {
    check_contradiction_status,
    check_current_grounding,
    create_derived_from_edge,
    follow_supersession_chain,
    preserve_historical_trace,
    reconsolidate_memory,
} from './reconsolidation.js';

const provenance: Provenance = { created_by: 'test', extraction_method: 'manual', source_trace: [] } as Provenance;

const node_input = (id: string, statement: string, observed_at = 0) => ({
    id,
    content: { raw: statement, canonical: statement.toLowerCase(), summary: statement },
    facets: empty_facets(),
    world: { world_id: 'w', parent_world_id: null, zone: 'endocortex' as const, scope_path: [] },
    temporal: { valid_from: observed_at, valid_to: null, observed_at, recorded_at: 0, superseded_at: null },
    contract: default_contract(),
    grounding: { worlddb_ref: null, source_ids: [], grounding_score: 0 },
    state: default_node_state(),
    vectors: { semantic: null, type_vector: null, world_vector: null },
    provenance,
});

const edge = (type: string, from: string, to: string, at = 0) => create_hydro_edge({
    from, to, type, confidence: 0.9, weight: 1,
    temporal: { valid_from: at, valid_to: null, observed_at: at, recorded_at: at },
    handler: { handler: type, params: {} },
    provenance,
});

const source: GroundingSource = { id: 'src-1', kind: 'manual', reliability: 0.9 };

test('follow_supersession_chain orders oldest to newest and marks superseded nodes', () => {
    const a = create_hydro_node(node_input('a', 'fact one', 1));
    const b = create_hydro_node(node_input('b', 'fact two', 2));
    const c = create_hydro_node(node_input('c', 'fact three', 3));
    // edges run new -> old: b supersedes a, c supersedes b
    const edges = [edge('supersedes', 'b', 'a', 2), edge('supersedes', 'c', 'b', 3)];
    const nodes = new Map([a, b, c].map((n) => [n.id, n]));
    const ctx = { now: 10, nodes: [a, b, c], edges, get_node: (id: string) => nodes.get(id) };

    const view = follow_supersession_chain(a, ctx);
    assert.deepEqual(view.ordered, ['a', 'b', 'c']);
    assert.equal(view.current?.id, 'c');
    assert.equal(view.superseded, true);

    const head = follow_supersession_chain(c, ctx);
    assert.equal(head.superseded, false);
    assert.equal(head.current?.id, 'c');
});

test('follow_supersession_chain tolerates cycles and missing nodes', () => {
    const a = create_hydro_node(node_input('a', 'fact', 1));
    const edges = [edge('supersedes', 'a', 'ghost', 1), edge('supersedes', 'ghost', 'a', 2)];
    const view = follow_supersession_chain(a, { now: 10, nodes: [a], edges });
    assert.ok(view.ordered.length <= 3, 'cycle must terminate');
    assert.equal(view.current?.id, 'a');
});

test('check_contradiction_status warns on unresolved contradictions and clamps pressure', () => {
    const node = create_hydro_node(node_input('n1', 'claim', 1));
    const contradiction: Contradiction = {
        id: 'c1', node_a: 'n1', node_b: 'n2', severity: 0.9, created_at: 1,
        resolved: false, pressure: 1.4,
    };
    const status = check_contradiction_status(node, {
        now: 10,
        contradictions: [contradiction],
        contradiction_pressure_of: () => 1.4,
    });
    assert.equal(status.contradicted, true);
    assert.equal(status.unresolved, true);
    assert.equal(status.pressure, 1);
    assert.equal(status.warning, 'unresolved contradiction: do not use as current truth');

    const resolved = check_contradiction_status(node, {
        now: 10,
        contradictions: [{ ...contradiction, resolved: true }],
    });
    assert.equal(resolved.unresolved, false);
    assert.equal(resolved.warning, 'previously contradicted (now resolved)');
});

test('check_current_grounding confirms live facts and rejects expired ones', () => {
    const worlddb = new InMemoryWorldDB(() => 10);
    const live = create_exocortex_fact({
        ref: 'fact:live', statement: 'the deploy finished', source,
        vector: [1, 0], observed_at: 5, valid_from: 5, valid_to: null,
    });
    const expired = create_exocortex_fact({
        ref: 'fact:old', statement: 'the deploy finished', source,
        vector: [1, 0], observed_at: 1, valid_from: 1, valid_to: 3,
    });
    worlddb.upsert(live);
    worlddb.upsert(expired);

    const grounded_node = create_hydro_node({
        ...node_input('g1', 'the deploy finished', 6),
        grounding: { worlddb_ref: 'fact:live', source_ids: ['src-1'], grounding_score: 0.9 },
        vectors: { semantic: [1, 0], type_vector: null, world_vector: null },
    });
    const live_status = check_current_grounding(grounded_node, { now: 10, worlddb });
    assert.equal(live_status.grounded, true);
    assert.equal(live_status.still_valid, true);
    assert.equal(live_status.reconciliation, 'confirmed');
    assert.equal(live_status.fact_ref, 'fact:live');
    assert.ok(live_status.trace !== null);

    const expired_node = create_hydro_node({
        ...node_input('g2', 'the deploy finished', 2),
        grounding: { worlddb_ref: 'fact:old', source_ids: ['src-1'], grounding_score: 0.9 },
        vectors: { semantic: [1, 0], type_vector: null, world_vector: null },
    });
    const expired_status = check_current_grounding(expired_node, { now: 10, worlddb });
    assert.equal(expired_status.still_valid, false);
    assert.equal(expired_status.reconciliation, 'contradicted');

    const plain = create_hydro_node(node_input('g3', 'no grounding', 1));
    const missing = check_current_grounding(plain, { now: 10, worlddb });
    assert.equal(missing.grounded, false);
    assert.equal(missing.reconciliation, 'subjective_only');
});

test('check_current_grounding prefers a grounds edge over the node ref', () => {
    const worlddb = new InMemoryWorldDB(() => 10);
    const via_edge = create_exocortex_fact({
        ref: 'fact:edge', statement: 'edge fact', source, observed_at: 5,
    });
    worlddb.upsert(via_edge);
    const node = create_hydro_node(node_input('n1', 'edge fact', 6));
    const status = check_current_grounding(node, {
        now: 10,
        worlddb,
        edges: [edge('grounds', 'n1', 'fact:edge', 6)],
    });
    assert.equal(status.grounded, true);
    assert.equal(status.fact_ref, 'fact:edge');
});

test('reconsolidate_memory recommends historical for superseded and associative for unresolved contradictions', () => {
    const old = create_hydro_node(node_input('old', 'old fact', 1));
    const current = create_hydro_node(node_input('new', 'new fact', 2));
    const nodes = new Map([old, current].map((n) => [n.id, n]));
    const contradiction: Contradiction = {
        id: 'c1', node_a: 'old', node_b: 'other', severity: 0.5, created_at: 1,
        resolved: false, pressure: 0.5,
    };
    const view = reconsolidate_memory(old, {
        now: 10,
        nodes: [old, current],
        edges: [edge('supersedes', 'new', 'old', 2)],
        get_node: (id: string) => nodes.get(id),
        contradictions: [contradiction],
    });
    assert.equal(view.is_superseded, true);
    assert.equal(view.current_truth?.id, 'new');
    assert.equal(view.recommended_mode, 'associative', 'unresolved contradiction outranks supersession');
    assert.ok(view.warnings.some((w) => w.includes('superseded')));
    assert.ok(view.warnings.some((w) => w.includes('contradiction')));

    const clean = reconsolidate_memory(current, {
        now: 10,
        nodes: [old, current],
        edges: [edge('supersedes', 'new', 'old', 2)],
        get_node: (id: string) => nodes.get(id),
    });
    assert.equal(clean.is_superseded, false);
    assert.equal(clean.recommended_mode, 'strict');
});

test('preserve_historical_trace snapshots temporal, status, and provenance', () => {
    const node = create_hydro_node({
        ...node_input('h1', 'trace me', 5),
        temporal: { valid_from: 4, valid_to: 9, observed_at: 5, recorded_at: 6, superseded_at: 8 },
    });
    const trace = preserve_historical_trace(node);
    assert.equal(trace.memory_id, 'h1');
    assert.equal(trace.valid_from, 4);
    assert.equal(trace.valid_to, 9);
    assert.equal(trace.superseded_at, 8);
    assert.equal(trace.status_at_recall, node.state.status);
    assert.equal(trace.provenance, node.provenance);
});

test('create_derived_from_edge links a summary to its origin immutably', () => {
    const derived = create_derived_from_edge('sum:1', 'mem:1', 42);
    assert.equal(derived.type, 'derived_from');
    assert.equal(derived.from, 'sum:1');
    assert.equal(derived.to, 'mem:1');
    assert.equal(derived.temporal.valid_from, 42);
    assert.equal(derived.provenance.created_by, 'reconsolidation');
});
