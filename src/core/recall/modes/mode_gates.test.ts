/*
*      __                      __  ___
*     / /   ____  ____  ____ _/  |/  /__  ____ ___  ____  _______  __
*    / /   / __ `/ __ `/ __ `/ /|_/ / _ \/ __ `__ \/ __ \/ ___/ / / /
*   / /___/ /_/ / / / / /_/ / /  / /  __/ / / / / / /_/ / /  / /_/ /
*  /_____/\____/_/ /_/\__, /_/  /_/\___/_/ /_/ /_/ /____/_/   \__, /
                     /____/                                 /____/
*
*  cavira oss (c) 2026  -  nullure (c) 2026
*  ----------------------------------------------------------
*  file  : src/core/recall/mode_gates.test.ts
*  usage : checks per-mode recall gates, permission scopes, and hopfield recall
*/

import assert from 'node:assert/strict';
import test from 'node:test';
import type { HydroNode } from '../../types/hydro_node.js';
import type { GateContext } from '../../types/recall_mode.js';
import { apply_contract_gate, gate_nodes } from './contract_gate.js';
import { gate_associative_recall, gate_historical_recall, gate_node_access, gate_strict_recall, gate_world_grounded_recall } from './mode_gates.js';
import { hopfield_recall } from './hopfield_recall.js';

const node = (overrides: {
    contract?: Record<string, unknown>;
    state?: Record<string, unknown>;
    temporal?: Record<string, unknown>;
    facets?: Record<string, unknown>;
    grounding?: Record<string, unknown>;
    provenance?: Record<string, unknown>;
    metadata?: Record<string, unknown>;
} = {}) => ({
    id: 'n1',
    content_hash: 'h',
    content: { raw: 'x', canonical: 'x', summary: '' },
    facets: { emotional: null, ...(overrides.facets ?? {}) },
    world: { world_id: 'w', parent_world_id: null, zone: 'endocortex', scope_path: [] },
    temporal: { valid_from: 0, valid_to: null, observed_at: 0, recorded_at: 0, superseded_at: null, ...(overrides.temporal ?? {}) },
    contract: {
        use_for_reasoning: true, requires_grounding: false, expires_if_unconfirmed: false,
        max_valid_duration: null, source_required: false, use_for_associative_recall: true,
        privacy_level: 'public', source_permission: null, ...(overrides.contract ?? {}),
    },
    grounding: { worlddb_ref: null, source_ids: [], grounding_score: 0.5, ...(overrides.grounding ?? {}) },
    state: { status: 'active', confidence: 0.9, ...(overrides.state ?? {}) },
    vectors: { semantic: null, type_vector: null, world_vector: null },
    provenance: { created_by: 'u1', source_trace: [{ ref: 's' }], ...(overrides.provenance ?? {}) },
    metadata: overrides.metadata ?? {},
}) as unknown as HydroNode;

const ctx = (overrides: Partial<GateContext> = {}): GateContext => ({ now: 1000, ...overrides });

test('gate_node_access allows public or missing permissions and enforces each scope', () => {
    assert.deepEqual(gate_node_access(node(), ctx()), { allowed: true, reason: null });
    const private_node = node({ contract: { source_permission: { scope: 'private' } } });
    assert.equal(gate_node_access(private_node, ctx()).allowed, false);
    assert.equal(gate_node_access(private_node, ctx({ permission_context: { allow_private: true } })).allowed, true);

    const user_node = node({ contract: { source_permission: { scope: 'user_only', user_ids: ['u1'] } } });
    assert.equal(gate_node_access(user_node, ctx({ permission_context: { user_id: 'u1' } })).allowed, true);
    assert.equal(gate_node_access(user_node, ctx({ permission_context: { user_id: 'u2' } })).allowed, false);

    const team_node = node({ contract: { source_permission: { scope: 'team', team_ids: ['t1'] } } });
    assert.equal(gate_node_access(team_node, ctx({ permission_context: { team_ids: ['t1'] } })).allowed, true);
    assert.equal(gate_node_access(team_node, ctx({ permission_context: { team_ids: ['t2'] } })).allowed, false);

    const project_node = node({ contract: { source_permission: { scope: 'project', project_ids: ['p1'] } } });
    assert.equal(gate_node_access(project_node, ctx({ permission_context: { project_ids: ['p1'] } })).allowed, true);
    assert.equal(gate_node_access(project_node, ctx({ permission_context: { project_ids: ['p2'] } })).allowed, false);
});

test('gate_strict_recall admits a clean node and reports each rejection reason', () => {
    const clean = gate_strict_recall(node(), ctx());
    assert.equal(clean.allowed, true);
    assert.equal(clean.mode, 'strict');
    assert.equal(clean.label, 'active');

    const denied = gate_strict_recall(node({
        state: { status: 'superseded' },
        contract: { use_for_reasoning: false, privacy_level: 'public' },
    }), ctx());
    assert.equal(denied.allowed, false);
    assert.ok(denied.reasons.includes('superseded'));
    assert.ok(denied.reasons.includes('contract forbids reasoning'));
    assert.equal(denied.label, 'superseded');

    const low_confidence = gate_strict_recall(node({ state: { confidence: 0.1 } }), ctx());
    assert.equal(low_confidence.allowed, false);
    assert.ok(low_confidence.reasons.some((reason) => reason.includes('low confidence')));

    const ungrounded = gate_strict_recall(node({ contract: { requires_grounding: true }, grounding: { grounding_score: 0.1 } }), ctx());
    assert.equal(ungrounded.allowed, false);
    assert.ok(ungrounded.reasons.includes('ungrounded but grounding required'));

    const no_source = gate_strict_recall(node({ contract: { source_required: true }, provenance: { source_trace: [] }, grounding: { source_ids: [] } }), ctx());
    assert.equal(no_source.allowed, false);
    assert.ok(no_source.reasons.includes('source required but missing'));
});

test('gate_strict_recall rejects expired nodes and honors ctx grounding override', () => {
    const expired = node({ temporal: { valid_to: 500 } });
    assert.equal(gate_strict_recall(expired, ctx()).allowed, false);
    const grounded_override = gate_strict_recall(
        node({ contract: { requires_grounding: true }, grounding: { grounding_score: 0.1 } }),
        ctx({ grounding_score: 0.9 }),
    );
    assert.equal(grounded_override.allowed, true);
});

test('gate_historical_recall requires at or as_of and checks the matching bitemporal axis', () => {
    const fact = node({ temporal: { valid_from: 10, valid_to: 50, recorded_at: 20, superseded_at: 60 } });
    assert.equal(gate_historical_recall(fact, ctx()).allowed, false);
    assert.ok(gate_historical_recall(fact, ctx()).reasons[0].includes('requires'));

    const at_valid = gate_historical_recall(fact, ctx({ at: 30 }));
    assert.equal(at_valid.allowed, true);
    assert.equal(at_valid.label, 'superseded');
    assert.equal(gate_historical_recall(fact, ctx({ at: 60 })).allowed, false);

    const as_of = gate_historical_recall(fact, ctx({ as_of: 40 }));
    assert.equal(as_of.allowed, true);
    assert.equal(gate_historical_recall(fact, ctx({ as_of: 70 })).allowed, false);

    const private_fact = node({ contract: { source_permission: { scope: 'private' } }, temporal: { valid_from: 0 } });
    assert.equal(gate_historical_recall(private_fact, ctx({ at: 10 })).allowed, false);
});

test('gate_associative_recall is permissive but labels admitted nodes', () => {
    const plain = gate_associative_recall(node(), ctx());
    assert.equal(plain.allowed, true);
    assert.equal(plain.label, 'active');

    const emotional = gate_associative_recall(node({ facets: { emotional: 0.8 } }), ctx());
    assert.equal(emotional.label, 'emotional_residue');

    const superseded = gate_associative_recall(node({ state: { status: 'superseded' } }), ctx());
    assert.equal(superseded.label, 'superseded');

    const weak = gate_associative_recall(node({ state: { confidence: 0.1 } }), ctx());
    assert.equal(weak.label, 'weak_pattern');

    const forbidden = gate_associative_recall(node({ contract: { use_for_associative_recall: false } }), ctx());
    assert.equal(forbidden.allowed, false);
    const secret = gate_associative_recall(node({ contract: { privacy_level: 'secret' } }), ctx());
    assert.equal(secret.allowed, false);
});

test('gate_world_grounded_recall requires grounding, freshness, provenance, and reliability', () => {
    const grounded_node = node({ grounding: { worlddb_ref: 'fact:1', grounding_score: 0.9 } });
    const full = gate_world_grounded_recall(grounded_node, ctx({ freshness: 0.9, source_reliability: 0.9 }));
    assert.equal(full.allowed, true);
    assert.equal(full.label, 'grounded');

    const bare = gate_world_grounded_recall(node(), ctx({ freshness: 0.9, source_reliability: 0.9 }));
    assert.equal(bare.allowed, false);
    assert.ok(bare.reasons.includes('not grounded to an external fact'));

    const stale = gate_world_grounded_recall(grounded_node, ctx({ freshness: 0.1, source_reliability: 0.9 }));
    assert.equal(stale.allowed, false);
    assert.ok(stale.reasons.includes('grounding not fresh enough'));

    const no_provenance = gate_world_grounded_recall(
        node({ grounding: { worlddb_ref: 'f', grounding_score: 0.9 }, provenance: { source_trace: [] }, grounding_extra: undefined } as never),
        ctx({ freshness: 0.9, source_reliability: 0.9 }),
    );
    assert.equal(no_provenance.allowed, false);
});

test('apply_contract_gate dispatches per mode and rejects unknown modes', () => {
    assert.equal(apply_contract_gate(node(), 'strict', ctx()).mode, 'strict');
    assert.equal(apply_contract_gate(node(), 'historical', ctx({ at: 5 })).mode, 'historical');
    assert.equal(apply_contract_gate(node(), 'associative', ctx()).mode, 'associative');
    assert.equal(apply_contract_gate(node(), 'world_grounded', ctx()).mode, 'world_grounded');
    const unknown = apply_contract_gate(node(), 'bogus' as never, ctx());
    assert.equal(unknown.allowed, false);
    assert.ok(unknown.reasons[0].includes('unknown recall mode'));
});

test('gate_nodes returns only admitted nodes with their gate results', () => {
    const good = node();
    const bad = node({ state: { status: 'superseded' } });
    const gated = gate_nodes([good, bad], 'strict', ctx());
    assert.equal(gated.length, 1);
    assert.equal(gated[0].node.id, 'n1');
});

test('hopfield_recall returns empty for no memories and weighted sums otherwise', () => {
    assert.deepEqual(hopfield_recall([1], [], 8), { retrieved: [], weights: [], best: null });

    const memories = [
        { id: 'a', key: [1, 0], value: [1, 0] },
        { id: 'b', key: [0, 1], value: [0, 1] },
    ];
    const result = hopfield_recall([1, 0], memories);
    const total = result.weights.reduce((sum, weight) => sum + weight.weight, 0);
    assert.ok(Math.abs(total - 1) < 1e-9);
    assert.equal(result.best?.id, 'a');
    assert.ok(result.retrieved[0] > 0.5 && result.retrieved[1] < 0.5);

    const zero_beta = hopfield_recall([1, 0], memories, 0);
    assert.ok(Math.abs(zero_beta.weights[0].weight - 0.5) < 1e-9);
});
