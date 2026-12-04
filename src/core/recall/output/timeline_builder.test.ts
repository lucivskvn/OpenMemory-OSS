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
*  file  : src/core/recall/timeline_builder.test.ts
*  usage : checks bitemporal timeline entries, filters, and supersession chains
*/

import assert from 'node:assert/strict';
import test from 'node:test';
import type { HydroEdge } from '../../types/hydro_edge.js';
import type { HydroNode } from '../../types/hydro_node.js';
import { build_supersession_chains, build_timeline } from './timeline_builder.js';

const node = (id: string, temporal: Partial<HydroNode['temporal']> = {}, status = 'active') => ({
    id,
    content_hash: `h-${id}`,
    content: { raw: id, canonical: id, summary: '' },
    facets: {},
    world: { world_id: 'w', parent_world_id: null, zone: 'endocortex', scope_path: [] },
    temporal: {
        valid_from: 0, valid_to: null, observed_at: 0, recorded_at: 0, superseded_at: null,
        ...temporal,
    },
    contract: {},
    grounding: { worlddb_ref: null, source_ids: [], grounding_score: 0 },
    state: { status },
    vectors: { semantic: null, type_vector: null, world_vector: null },
    provenance: { created_by: 'u1', source_trace: [] },
    metadata: {},
}) as unknown as HydroNode;

const edge = (from: string, to: string, type = 'supersedes'): HydroEdge => ({
    id: `${from}->${to}`,
    from, to, type, confidence: 1, weight: 1,
    temporal: {}, handler: {}, provenance: { created_by: 'u1', source_trace: [] },
} as unknown as HydroEdge);

test('build_timeline sorts entries by valid_from then recorded_at and flags currency', () => {
    const a = node('a', { valid_from: 10, recorded_at: 5 });
    const b = node('b', { valid_from: 5, recorded_at: 9 });
    const timeline = build_timeline([a, b], [], { now: 100 });
    assert.deepEqual(timeline.entries.map((entry) => entry.id), ['b', 'a']);
    assert.ok(timeline.entries.every((entry) => entry.is_current));
});

test('is_current requires unsuperseded, recorded, and valid at now', () => {
    const live = node('live', { valid_from: 0, recorded_at: 10 });
    const future = node('future', { valid_from: 200, recorded_at: 10 });
    const old = node('old', { valid_from: 0, valid_to: 50, recorded_at: 10 });
    const superseded = node('sup', { superseded_at: 80 });
    const timeline = build_timeline([live, future, old, superseded], [], { now: 100 });
    const by_id = new Map(timeline.entries.map((entry) => [entry.id, entry]));
    assert.equal(by_id.get('live')!.is_current, true);
    assert.equal(by_id.get('future')!.is_current, false);
    assert.equal(by_id.get('old')!.is_current, false);
    assert.equal(by_id.get('sup')!.is_current, false);
    assert.deepEqual(timeline.current_truth.map((n) => n.id), ['live']);
});

test('valid_time and recorded_time populate the bitemporal views', () => {
    const fact = node('fact', { valid_from: 10, valid_to: 50, recorded_at: 20, superseded_at: 60 });
    const timeline = build_timeline([fact], [], { now: 100, valid_time: 30, recorded_time: 40 });
    assert.equal(timeline.entries[0].valid_at_query, true);
    assert.equal(timeline.entries[0].believed_at_query, true);
    assert.deepEqual(timeline.world_truth_at_time.map((n) => n.id), ['fact']);
    assert.deepEqual(timeline.agent_belief_at_time.map((n) => n.id), ['fact']);

    const outside = build_timeline([fact], [], { now: 100, valid_time: 60, recorded_time: 70 });
    assert.equal(outside.entries[0].valid_at_query, false);
    assert.equal(outside.entries[0].believed_at_query, false);
    assert.equal(outside.world_truth_at_time.length, 0);
    assert.equal(outside.agent_belief_at_time.length, 0);
});

test('build_supersession_chains links supersedes edges oldest-first and ignores other types', () => {
    const old = node('old');
    const mid = node('mid');
    const current = node('current');
    const unrelated = node('other');
    const edges = [
        edge('mid', 'old'),
        edge('current', 'mid'),
        edge('unrelated', 'old', 'contradicts'),
    ];
    const chains = build_supersession_chains([old, mid, current, unrelated], edges);
    assert.deepEqual(chains, [{ ordered: ['old', 'mid', 'current'] }]);
});

test('chains skip edges whose endpoints are absent and singleton nodes', () => {
    const lone = node('lone');
    const chains = build_supersession_chains([lone], [edge('ghost', 'lone')]);
    assert.deepEqual(chains, []);
});
