/*
*      __                      __  ___
*     / /   ____  ____  ____ _/  |/  /__  ____ ___  ____  _______  __
*    / /   / __ \/ __ \/ __ `/ /|_/ / _ \/ __ `__ \/ __ \/ ___/ / / /
*   / /___/ /_/ / / / / /_/ / /  / /  __/ / / / / / /_/ / /  / /_/ /
*  /_____/\____/_/ /_/\__, /_/  /_/\___/_/ /_/ /_/\____/_/   \__, /
*                     /____/                                 /____/
 *
 *  cavira oss (c) 2026  -  nullure (c) 2026
 *  ----------------------------------------------------------
 *  file  : src/core/recall/associative_recall.test.ts
 *  usage : checks associative recall channel scoring, gating, and trace output
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import type { HydroNode } from '../../types/hydro_node.js';
import {
    associative_recall,
    associative_policy_from_env,
    default_associative_policy,
    type AssociativeDeps,
} from './associative_recall.js';

const node = (id: string, overrides: {
    raw?: string;
    summary?: string;
    role?: string;
    conversation_id?: string;
    observed_at?: number;
    status?: string;
    confidence?: number;
    salience?: number;
    semantic?: number[] | null;
    superseded_at?: number | null;
    use_for_associative?: boolean;
    privacy?: string;
    claims?: { kind: string; predicate: string; object: string; topic: string }[];
} = {}) => ({
    id,
    content_hash: `h-${id}`,
    content: { raw: overrides.raw ?? `memory about ${id}`, canonical: overrides.raw ?? `memory about ${id}`, summary: overrides.summary ?? '', claims: overrides.claims ?? [] },
    facets: { emotional: null },
    world: { world_id: 'w1', parent_world_id: null, zone: 'endocortex', scope_path: [] },
    temporal: { valid_from: 0, valid_to: null, observed_at: overrides.observed_at ?? 100, recorded_at: 100, superseded_at: overrides.superseded_at ?? null },
    contract: {
        use_for_reasoning: true, requires_grounding: false, expires_if_unconfirmed: false,
        max_valid_duration: null, source_required: false,
        use_for_associative_recall: overrides.use_for_associative ?? true,
        privacy_level: overrides.privacy ?? 'public', source_permission: null,
    },
    grounding: { worlddb_ref: null, source_ids: [], grounding_score: 0.5 },
    state: { status: overrides.status ?? 'active', confidence: overrides.confidence ?? 0.9, salience: overrides.salience ?? 0.5 },
    vectors: { semantic: overrides.semantic === undefined ? [1, 0] : overrides.semantic, type_vector: null, world_vector: null },
    provenance: { created_by: 'u1', source_trace: [] },
    metadata: { role: overrides.role, conversation_id: overrides.conversation_id },
}) as unknown as HydroNode;

const deps_for = (nodes: HydroNode[], extra: Partial<AssociativeDeps> = {}): AssociativeDeps => ({
    index: { active_nodes: () => nodes, cold_scans: 0 } as never,
    ...extra,
});

test('associative_recall admits nodes, ranks by score, and reports trace counts', () => {
    const nodes = [node('a', { raw: 'user likes tea' }), node('b', { raw: 'unrelated gardening notes' })];
    const result = associative_recall({ text: 'what does the user like', now: 1000, at: 1000, vector: [1, 0] }, deps_for(nodes));
    assert.equal(result.kind, 'associative');
    assert.equal(result.trace.admitted, 2);
    assert.equal(result.trace.rejected, 0);
    assert.ok(result.items.length >= 1);
    for (let i = 1; i < result.items.length; i++) {
        assert.ok(result.items[i - 1].score >= result.items[i].score);
    }
    assert.equal(result.items[0].breakdown.score, result.items[0].score);
});

test('associative_recall deduplicates identical content_hash assertions within a world', () => {
    const shared_hash = 'h-duplicate-content';
    const older = { ...node('dup-old', { raw: 'the deploy window is tuesday' }), content_hash: shared_hash };
    const newer = {
        ...node('dup-new', { raw: 'the deploy window is tuesday' }),
        content_hash: shared_hash,
        temporal: { ...node('x').temporal, valid_from: 0, valid_to: null, observed_at: 200, recorded_at: 200, superseded_at: null },
    };
    const distinct = node('other', { raw: 'unrelated database migration notes' });
    const result = associative_recall(
        { text: 'deploy window', now: 1000, at: 1000, k: 10 },
        deps_for([older, newer, distinct]),
    );
    const duplicates = result.items.filter((item) => item.node.content.raw === 'the deploy window is tuesday');
    assert.equal(duplicates.length, 1, 'byte-identical assertions must not consume multiple k-slots');
    assert.equal(duplicates[0].node.id, 'dup-new', 'the newest assertion represents the group');
});

test('associative_recall keeps identical content asserted in different worlds', () => {
    const shared_hash = 'h-cross-world';
    const in_w1 = { ...node('w1-copy', { raw: 'shared fact' }), content_hash: shared_hash };
    const in_w2 = {
        ...node('w2-copy', { raw: 'shared fact' }),
        content_hash: shared_hash,
        world: { world_id: 'w2', parent_world_id: null, zone: 'endocortex', scope_path: [] },
    };
    const result = associative_recall(
        { text: 'shared fact', now: 1000, at: 1000, k: 10 },
        deps_for([in_w1, in_w2 as HydroNode]),
    );
    const copies = result.items.filter((item) => item.node.content.raw === 'shared fact');
    assert.equal(copies.length, 2, 'per-world assertions are distinct memories');
});

test('associative_recall honors k limit and returns empty items for k=0', () => {
    const nodes = [node('a'), node('b'), node('c')];
    const limited = associative_recall({ text: 'anything', now: 1000, at: 1000, k: 1 }, deps_for(nodes));
    assert.equal(limited.items.length, 1);
    const none = associative_recall({ text: 'anything', now: 1000, at: 1000, k: 0 }, deps_for(nodes));
    assert.equal(none.items.length, 0);
});

test('associative_recall rejects gated nodes and records them in trace candidates', () => {
    const nodes = [node('ok'), node('blocked', { use_for_associative: false })];
    const result = associative_recall({ text: 'query', now: 1000, at: 1000 }, deps_for(nodes));
    assert.equal(result.trace.admitted, 1);
    assert.equal(result.trace.rejected, 1);
    const rejected = result.trace.candidates.find((c) => c.id === 'blocked');
    assert.equal(rejected?.admitted, false);
});

test('associative_recall labels superseded and low-confidence nodes', () => {
    const nodes = [
        node('old', { status: 'superseded', superseded_at: 50 }),
        node('weak', { confidence: 0.01 }),
        node('fine'),
    ];
    const result = associative_recall({ text: 'query', now: 1000, at: 1000 }, deps_for(nodes));
    const labels = new Map(result.items.map((item) => [item.node.id, item.label]));
    assert.equal(labels.get('old'), 'superseded');
    assert.equal(labels.get('weak'), 'weak_pattern');
    assert.equal(labels.get('fine'), 'active');
});

test('first-person queries activate the speaker channel for user-role nodes', () => {
    const nodes = [node('mine', { role: 'user', raw: 'I prefer green tea' }), node('theirs', { role: 'assistant', raw: 'I prefer green tea' })];
    const result = associative_recall({ text: 'what do I like', now: 1000, at: 1000 }, deps_for(nodes));
    const mine = result.items.find((item) => item.node.id === 'mine');
    const theirs = result.items.find((item) => item.node.id === 'theirs');
    assert.equal(mine?.breakdown.speaker, 1);
    assert.equal(theirs?.breakdown.speaker, 0);
});

test('exception queries enable matrix polarity scoring', () => {
    const nodes = [node('smooth', { raw: 'the deploy always went smoothly without issues' })];
    const result = associative_recall({ text: 'did it always go smoothly', now: 1000, at: 1000 }, deps_for(nodes));
    assert.equal(result.trace.matrix.enabled, true);
});

test('hopfield remains disabled by default policy', () => {
    const nodes = [node('a', { semantic: [1, 0] })];
    const result = associative_recall({ text: 'query', now: 1000, at: 1000, vector: [1, 0] }, deps_for(nodes));
    assert.equal(result.hopfield, null);
    const policy = default_associative_policy();
    policy.flags.hopfield = true;
    const with_hopfield = associative_recall({ text: 'query', now: 1000, at: 1000, vector: [1, 0] }, deps_for(nodes), policy);
    assert.ok(with_hopfield.hopfield);
});

test('world scoping via world_id and world_graph restricts retrieval', () => {
    const graph = { query_world_subtree: () => ({ world_ids: ['w-scoped'] }) } as never;
    const seen: unknown[] = [];
    const deps: AssociativeDeps = {
        index: { active_nodes: (ids: unknown) => { seen.push(ids); return []; }, cold_scans: 0 } as never,
        world_graph: graph,
    };
    associative_recall({ text: 'query', now: 1000, at: 1000, world_id: 'w-scoped' }, deps);
    assert.deepEqual(seen[0], ['w-scoped']);
});

test('associative_policy_from_env honors feature flag overrides', () => {
    const env = { OM_MATRIX_RETRIEVAL: '0', OM_RM3: '1', LONGMEMORY_SESSION_COVERAGE: '1' } as NodeJS.ProcessEnv;
    const policy = associative_policy_from_env(env);
    assert.equal(policy.flags.matrix_retrieval, false);
    assert.equal(policy.flags.rm3, true);
    assert.equal(policy.flags.session_coverage, true);
    const overridden = associative_policy_from_env(env, { flags: { ...policy.flags, hopfield: true } });
    assert.equal(overridden.flags.hopfield, true);
});
