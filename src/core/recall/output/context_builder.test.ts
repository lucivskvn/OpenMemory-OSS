/*
*      __                      __  ___
*     / /   ____  ____  ____ _/  |/  /__  ____ ___  ____  _______  __
*    / /   / __ `/ __ `/ __ `/ /|_/ / _ \/ __ `__ \/ __ \/ ___/ / / /
*   / /___/ /_/ / / / / /_/ / /  / /  __/ / / / / / /_/ / /  / /_/ /
*  /_____/\____/_/ /_/\__, /_/  /_/\___/_/ /_/ /_/ /____/_/   \__, /
*                     /____/                                 /____/
*
*  cavira oss (c) 2026  -  nullure (c) 2026
*  ----------------------------------------------------------
*  file  : src/core/recall/context_builder.test.ts
*  usage : checks token counting and budgeted context packet assembly
*/

import assert from 'node:assert/strict';
import test from 'node:test';
import type { HydroNode } from '../../types/hydro_node.js';
import { build_context_packet, count_tokens } from './context_builder.js';

const node = (id: string, raw: string, overrides: {
    world_id?: string; user_id?: string; created_by?: string;
    conversation_id?: string; observed_at?: number;
} = {}) => ({
    id,
    content_hash: `h-${id}`,
    content: { raw, canonical: raw, summary: '' },
    facets: {},
    world: { world_id: overrides.world_id ?? 'w', parent_world_id: null, zone: 'endocortex', scope_path: [] },
    temporal: {
        valid_from: overrides.observed_at ?? 0, valid_to: null,
        observed_at: overrides.observed_at ?? 0, recorded_at: 0, superseded_at: null,
    },
    contract: {},
    grounding: { worlddb_ref: null, source_ids: [], grounding_score: 0 },
    state: { status: 'active' },
    vectors: { semantic: null, type_vector: null, world_vector: null },
    provenance: { created_by: overrides.created_by ?? 'u1', source_trace: [] },
    metadata: {
        ...(overrides.user_id ? { user_id: overrides.user_id } : {}),
        ...(overrides.conversation_id ? { conversation_id: overrides.conversation_id } : {}),
    },
}) as unknown as HydroNode;

test('count_tokens returns 0 for blank text and at least 1 otherwise', () => {
    assert.equal(count_tokens(''), 0);
    assert.equal(count_tokens('   '), 0);
    assert.ok(count_tokens('hello') >= 1);
});

test('build_context_packet respects the token budget and skips oversized items', () => {
    const small = node('a', 'short');
    const huge = node('b', 'word '.repeat(500));
    const packet = build_context_packet([{ node: small }, { node: huge }], 64);
    assert.deepEqual(packet.items.map((item) => item.id), ['a']);
    assert.ok(packet.tokens_used <= packet.budget);
    assert.equal(packet.within_budget, true);
});

test('build_context_packet reports within_budget false never happens for skipped items', () => {
    const packet = build_context_packet([{ node: node('a', 'tiny') }], 8);
    assert.equal(packet.within_budget, true);
});

test('bundles join same-conversation members into the anchor evidence line', () => {
    const anchor = node('a', 'the answer', { conversation_id: 'c1', observed_at: 200 });
    const reply = node('r', 'the question', { conversation_id: 'c1', observed_at: 100 });
    const packet = build_context_packet([{ node: anchor }], 4096, {
        bundles: new Map([['a', [reply, anchor]]]),
    });
    assert.equal(packet.bundled_items, 1);
    const evidence = packet.evidence[0];
    assert.ok(evidence.text.includes('the question') && evidence.text.includes('the answer'));
    assert.ok(evidence.text.indexOf('the question') < evidence.text.indexOf('the answer'));
    assert.equal(evidence.sources?.length, 2);
});

test('bundle members must share world, identity, conversation, and precede the anchor', () => {
    const anchor = node('a', 'answer', { conversation_id: 'c1', observed_at: 200 });
    const wrong_world = node('w', 'other world', { world_id: 'w2', conversation_id: 'c1', observed_at: 100 });
    const wrong_user = node('u', 'other user', { user_id: 'u2', created_by: 'u2', conversation_id: 'c1', observed_at: 100 });
    const later = node('l', 'later turn', { conversation_id: 'c1', observed_at: 300 });
    const packet = build_context_packet([{ node: anchor }], 4096, {
        bundles: new Map([['a', [wrong_world, wrong_user, later]]]),
    });
    assert.equal(packet.bundled_items, 0);
});

test('forward_bundle_ids allow verified same-exchange replies to bundle', () => {
    const anchor = node('a', 'answer', { conversation_id: 'c1', observed_at: 200 });
    const reply = node('r', 'immediate reply', { conversation_id: 'c1', observed_at: 300 });
    const without = build_context_packet([{ node: anchor }], 4096, { bundles: new Map([['a', [reply]]]) });
    assert.equal(without.bundled_items, 0);
    const with_forward = build_context_packet([{ node: anchor }], 4096, {
        bundles: new Map([['a', [reply]]]),
        forward_bundle_ids: new Set(['r']),
    });
    assert.equal(with_forward.bundled_items, 1);
});

test('a bundle that busts the budget falls back to the unbundled item', () => {
    const anchor = node('a', 'answer', { conversation_id: 'c1', observed_at: 200 });
    const member = node('m', 'member '.repeat(200), { conversation_id: 'c1', observed_at: 100 });
    const anchor_cost = count_tokens('- [1970-01-01] answer') + 1;
    const packet = build_context_packet([{ node: anchor }], anchor_cost, {
        bundles: new Map([['a', [member]]]),
    });
    assert.equal(packet.bundled_items, 0);
    assert.deepEqual(packet.items.map((item) => item.id), ['a']);
});
