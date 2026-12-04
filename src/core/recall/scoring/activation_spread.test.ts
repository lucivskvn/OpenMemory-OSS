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
*  file  : src/core/recall/activation_spread.test.ts
*  usage : checks hop-limited activation spreading over hydro edges
*/

import assert from 'node:assert/strict';
import test from 'node:test';
import type { HydroEdge } from '../../types/hydro_edge.js';
import { legacy_spread_activation, spread_activation } from './activation_spread.js';

const edge = (id: string, from: string, to: string, overrides: { type?: string; weight?: number; confidence?: number } = {}): HydroEdge => ({
    id,
    from,
    to,
    type: overrides.type ?? 'refers_to',
    confidence: overrides.confidence ?? 1,
    weight: overrides.weight ?? 1,
    temporal: { valid_from: 0, valid_to: null, observed_at: 0, recorded_at: 0 },
    handler: { handler: null, params: {} },
    provenance: { created_by: 'test', extraction_method: 'manual' as const, source_trace: [] } as HydroEdge['provenance'],
});

test('spread_activation seeds normalized activation and reports hop frontiers', () => {
    const result = spread_activation(new Map([['a', 1]]), [edge('e1', 'a', 'b')], { max_hops: 1 });
    assert.equal(result.hops, 1);
    assert.deepEqual(result.frontier_by_hop, [['a'], ['b']]);
    assert.ok(result.visited.includes('a') && result.visited.includes('b'));
    const seed_activation = result.activation.get('a');
    const neighbour = result.activation.get('b');
    assert.ok(seed_activation !== undefined && neighbour !== undefined);
    assert.ok(seed_activation > neighbour);
});

test('spread_activation with no edges keeps only seeds above the minimum', () => {
    const result = spread_activation(new Map([['a', 1], ['b', 0.5]]), [], { max_hops: 2 });
    assert.deepEqual(result.frontier_by_hop, [['a', 'b'], []]);
    assert.equal(result.activation.get('a'), 1);
    assert.equal(result.activation.get('b'), 0.5);
});

test('spread_activation empty seeds produce an empty result', () => {
    const result = spread_activation(new Map(), [edge('e1', 'a', 'b')]);
    assert.equal(result.activation.size, 0);
    assert.equal(result.entropy, 0);
    assert.equal(result.peak, 0);
    assert.equal(result.bypassed, false);
});

test('spread_activation max_hops 0 visits only the seeds', () => {
    const result = spread_activation(new Map([['a', 1]]), [edge('e1', 'a', 'b')], { max_hops: 0 });
    assert.deepEqual(result.visited, ['a']);
    assert.deepEqual(result.frontier_by_hop, [['a']]);
    assert.equal(result.activation.get('b'), undefined);
});

test('spread_activation bidirectional spreads both ways; unidirectional does not', () => {
    const edges = [edge('e1', 'a', 'b')];
    const both = spread_activation(new Map([['b', 1]]), edges, { max_hops: 1, bidirectional: true });
    assert.ok(both.activation.has('a'));
    const one_way = spread_activation(new Map([['b', 1]]), edges, { max_hops: 1, bidirectional: false });
    assert.equal(one_way.activation.has('a'), false);
    assert.ok(one_way.activation.has('b'));
});

test('spread_activation ignores self-loops, non-positive weights, and clamps confidence', () => {
    const edges = [
        edge('self', 'a', 'a'),
        edge('zero', 'a', 'b', { weight: 0 }),
        edge('hot', 'a', 'c', { confidence: 5 }),
        edge('cold', 'a', 'd', { confidence: -1 }),
    ];
    const result = spread_activation(new Map([['a', 1]]), edges, { max_hops: 1 });
    assert.equal(result.visited.includes('b'), false);
    assert.equal(result.visited.includes('d'), false);
    assert.ok(result.visited.includes('c'));
    assert.equal(result.visited.filter((id) => id === 'a').length, 1);
});

test('spread_activation honours relation_weights overrides and min_activation cutoff', () => {
    const edges = [
        edge('strong', 'a', 'b', { type: 'refers_to' }),
        edge('weak', 'a', 'c', { type: 'custom' }),
    ];
    const boosted = spread_activation(new Map([['a', 1]]), edges, {
        max_hops: 1,
        relation_weights: { custom: 5 },
    });
    assert.ok((boosted.activation.get('c') ?? 0) > (boosted.activation.get('b') ?? 0));

    const strict = spread_activation(new Map([['a', 1]]), edges, { max_hops: 1, min_activation: 0.99 });
    assert.equal(strict.activation.size <= 2, true);
});

test('spread_activation bypasses normalization for large uniform spreads', () => {
    const leaves = Array.from({ length: 8 }, (_, i) => `l${i}`);
    const edges = leaves.map((leaf, i) => edge(`e${i}`, 's', leaf));
    const result = spread_activation(new Map([['s', 1]]), edges, { max_hops: 1, alpha: 0.8 });
    assert.equal(result.visited.length, 9);
    assert.equal(result.bypassed, true);
    assert.equal(result.activation.size, 0);
});

test('legacy_spread_activation keeps raw seed magnitudes and normalizes per hop', () => {
    const result = legacy_spread_activation(new Map([['a', 2]]), [edge('e1', 'a', 'b')], { max_hops: 1 });
    assert.ok(result.activation.has('a'));
    assert.ok(result.activation.has('b'));
    assert.equal(result.bypassed, false);

    const no_edges = legacy_spread_activation(new Map([['a', 2]]), [], { max_hops: 2 });
    assert.ok(Math.abs((no_edges.activation.get('a') ?? 0) - 0.4) < 1e-9);
});
