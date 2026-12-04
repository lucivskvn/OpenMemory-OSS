/*
*      __                      __  ___
*     / /   ____  ____  ____ _/  |/  /__  ____ ___  ____  _______  __
*    / /   / __ `/ __ `/ __ `/ /|_/ / _ / __ `__ / __ / ___/ / / /
*   / /___/ /_/ / / / / /_/ / /  / /  __/ / / / / / /_/ / /  / /_/ /
*  /_____/\____/_/ /_/\__, /_/  /_/\___/_/ /_/ /_/ /____/_/   \__, /
*                     /____/                                 /____/
*
*  cavira oss (c) 2026  -  nullure (c) 2026
*  ----------------------------------------------------------
*  file  : src/core/memory/decay_engine.test.ts
*  usage : unit tests for decay projection, tiering, and reinforcement
*/

import assert from 'node:assert/strict';
import test from 'node:test';
import type { HydroNode } from '../types/hydro_node.js';
import { decay_node, project_node_decay, reinforce_node } from './decay_engine.js';

const day_ms = 86_400_000;
const t0 = 1_000 * day_ms;

const node = (overrides: {
    observed_at?: number;
    activation?: number;
    salience?: number;
    confidence?: number;
    status?: string;
    reinforcement_count?: number;
    last_reinforced_at?: number | null;
    decay_updated_at?: number | null;
    grounding_score?: number;
    source_count?: number;
} = {}) => ({
    id: 'n1',
    content_hash: 'h',
    content: { raw: 'fact', canonical: 'fact', summary: '', claims: [] },
    facets: { emotional: null, procedural: null },
    world: { world_id: 'w1', parent_world_id: null, zone: 'endocortex', scope_path: [] },
    temporal: { valid_from: 0, valid_to: null, observed_at: overrides.observed_at ?? t0, recorded_at: t0, superseded_at: null },
    contract: { use_for_reasoning: true, requires_grounding: false, expires_if_unconfirmed: false, max_valid_duration: null, source_required: false, use_for_associative_recall: true, privacy_level: 'public', source_permission: null },
    grounding: { worlddb_ref: null, source_ids: Array.from({ length: overrides.source_count ?? 1 }, (_, i) => `s${i}`), grounding_score: overrides.grounding_score ?? 0.5 },
    state: {
        status: overrides.status ?? 'active',
        confidence: overrides.confidence ?? 0.9,
        salience: overrides.salience ?? 0.5,
        activation: overrides.activation ?? 0.8,
        reinforcement_count: overrides.reinforcement_count ?? 0,
        last_reinforced_at: overrides.last_reinforced_at ?? null,
        decay_updated_at: overrides.decay_updated_at ?? null,
    },
    vectors: { semantic: null, type_vector: null, world_vector: null },
    provenance: { created_by: 'u1', extraction_method: 'manual', source_trace: ['t'] },
    metadata: {},
}) as unknown as HydroNode;

test('fresh nodes project hot or warm tiers and decay toward the floor', () => {
    const fresh = project_node_decay(node(), t0 + day_ms);
    assert.ok(['hot', 'warm'].includes(fresh.tier));
    const aged = project_node_decay(node(), t0 + 200 * day_ms);
    assert.equal(aged.tier, 'cold');
    assert.ok(aged.activation < fresh.activation);
    assert.ok(aged.activation >= 0.05 - 1e-9, 'activation respects the floor');
});

test('strongly reinforced or salient nodes stay hot inside the hot window', () => {
    const reinforced = node({ reinforcement_count: 3 });
    assert.equal(project_node_decay(reinforced, t0 + 3 * day_ms).tier, 'hot');
    const salient = node({ salience: 0.9 });
    assert.equal(project_node_decay(salient, t0 + 3 * day_ms).tier, 'hot');
    const plain = node();
    assert.notEqual(project_node_decay(plain, t0 + 3 * day_ms).tier, 'hot');
});

test('decay_node lowers activation and stamps decay_updated_at', () => {
    const before = node({ activation: 0.9 });
    const after = decay_node(before, t0 + 60 * day_ms);
    assert.ok(after.state.activation < before.state.activation);
    assert.equal(after.state.decay_updated_at, t0 + 60 * day_ms);
    assert.equal(before.state.activation, 0.9, 'input node is not mutated');
});

test('reinforce_node raises activation, bumps the count, and refreshes the reference', () => {
    const before = node({ activation: 0.5 });
    const after = reinforce_node(before, t0 + 10 * day_ms);
    assert.ok(after.state.activation > before.state.activation);
    assert.equal(after.state.reinforcement_count, 1);
    assert.equal(after.state.last_reinforced_at, t0 + 10 * day_ms);
    assert.ok(after.state.activation <= 1);
});

test('reinforcement keeps a node hot where an unrewarded node has gone cold', () => {
    const reinforced = reinforce_node(node(), t0 + 40 * day_ms);
    const later = t0 + 45 * day_ms;
    assert.equal(project_node_decay(reinforced, later).tier, 'warm');
    assert.equal(project_node_decay(node({ observed_at: t0 }), later).tier, 'cold');
});

test('invalid policies and times are rejected', () => {
    assert.throws(() => project_node_decay(node(), Number.NaN), /finite/);
    assert.throws(() => project_node_decay(node(), t0, { warm_days: 1, hot_days: 7 }), /ordered/);
    assert.throws(() => project_node_decay(node(), t0, { activation_floor: 2 }), /between 0 and 1/);
    assert.throws(() => reinforce_node(node(), t0, 1.5), /between 0 and 1/);
});
