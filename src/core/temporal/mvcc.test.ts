/*
*      __                      __  ___
*     / /   ____  ____  ____ _/  |/  /__  ____ ___  ____  _______  __
*    / /   / __ `/ __ `/ __ `/ /|_/ / _ / __ `__ / __ / ___/ / / /
*   / /___/ /_/ / / / / /_/ / /  / /  __/ / / / / / /_/ / /  / /_/ /
*  /_____/\____/_/ /_/\__, /_/  /_/\___/_/ /_/ /_/\____/_/   \__, /
*                      /____/                                 /____/
*
*  cavira oss (c) 2026  -  nullure (c) 2026
*  ----------------------------------------------------------
*  file  : src/core/temporal/mvcc.test.ts
*  usage  : verifies bitemporal validity, supersession, and query filters
*/

import assert from 'node:assert/strict';
import test from 'node:test';
import type { HydroNode, NodeTemporal } from '../types/hydro_node.js';
import {
    close_transaction,
    close_validity,
    query_belief_as_of,
    query_bitemporal,
    query_current_truth,
    query_history,
    supersede_node,
} from './mvcc.js';

const temporal = (overrides: Partial<NodeTemporal> = {}): NodeTemporal => ({
    valid_from: 0,
    valid_to: null,
    observed_at: 0,
    recorded_at: 0,
    superseded_at: null,
    ...overrides,
});

const node = (id: string, time: Partial<NodeTemporal> = {}): HydroNode =>
    ({ id, temporal: temporal(time) }) as unknown as HydroNode;

test('close_validity and close_transaction patch only their temporal field', () => {
    const original = node('n1', { valid_from: 10, recorded_at: 20 });
    const validity = close_validity(original, 500);
    assert.equal(validity.temporal.valid_to, 500);
    assert.equal(validity.temporal.recorded_at, 20);
    assert.equal(validity.temporal.superseded_at, null);

    const transaction = close_transaction(original, 600);
    assert.equal(transaction.temporal.superseded_at, 600);
    assert.equal(transaction.temporal.valid_to, null);
    // inputs are not mutated
    assert.equal(original.temporal.valid_to, null);
    assert.equal(original.temporal.superseded_at, null);
});

test('supersede_node closes open validity and marks the old node superseded', () => {
    const old_node = node('old', { valid_from: 0, recorded_at: 100 });
    const new_node = node('new', { valid_from: 500, recorded_at: 500 });
    const { superseded, current } = supersede_node(old_node, new_node, 500);
    assert.equal(superseded.temporal.valid_to, 500);
    assert.equal(superseded.temporal.superseded_at, 500);
    assert.equal(current, new_node);
});

test('supersede_node keeps an already-closed validity window', () => {
    const old_node = node('old', { valid_from: 0, valid_to: 300, recorded_at: 100 });
    const { superseded } = supersede_node(old_node, node('new'), 500);
    assert.equal(superseded.temporal.valid_to, 300, 'valid_to earlier than now is preserved');
    assert.equal(superseded.temporal.superseded_at, 500);
});

test('query_current_truth keeps only unsuperseded, currently-valid nodes', () => {
    const now = 1_000;
    const current = node('current', { valid_from: 0, recorded_at: 100 });
    const future_validity = node('future', { valid_from: 2_000, recorded_at: 100 });
    const expired = node('expired', { valid_from: 0, valid_to: 500, recorded_at: 100 });
    const superseded = node('old', { valid_from: 0, recorded_at: 100, superseded_at: 800 });
    const not_yet_recorded = node('pending', { valid_from: 0, recorded_at: 2_000 });
    const result = query_current_truth([current, future_validity, expired, superseded, not_yet_recorded], now);
    assert.deepEqual(result.map((n) => n.id), ['current']);
});

test('query_history filters by valid-time window', () => {
    const at_400 = node('open', { valid_from: 0 });
    const closed = node('closed', { valid_from: 0, valid_to: 300 });
    const later = node('later', { valid_from: 500 });
    assert.deepEqual(query_history([at_400, closed, later], 400).map((n) => n.id), ['open']);
    assert.deepEqual(query_history([at_400, closed, later], 200).map((n) => n.id), ['open', 'closed']);
    assert.deepEqual(query_history([at_400, closed, later], 600).map((n) => n.id), ['open', 'later']);
});

test('query_belief_as_of filters by recorded-time window', () => {
    const old = node('old', { recorded_at: 100, superseded_at: 500 });
    const current = node('current', { recorded_at: 100 });
    const recent = node('recent', { recorded_at: 800 });
    assert.deepEqual(query_belief_as_of([old, current, recent], 400).map((n) => n.id), ['old', 'current']);
    assert.deepEqual(query_belief_as_of([old, current, recent], 900).map((n) => n.id), ['current', 'recent']);
});

test('query_bitemporal intersects valid and recorded windows', () => {
    const node_a = node('a', { valid_from: 0, valid_to: 600, recorded_at: 100, superseded_at: 700 });
    const node_b = node('b', { valid_from: 0, recorded_at: 100 });
    // valid_time 400 is inside a's validity but recorded_time 800 is past its supersession
    assert.deepEqual(query_bitemporal([node_a, node_b], 400, 800).map((n) => n.id), ['b']);
    assert.deepEqual(query_bitemporal([node_a, node_b], 400, 500).map((n) => n.id), ['a', 'b']);
});
