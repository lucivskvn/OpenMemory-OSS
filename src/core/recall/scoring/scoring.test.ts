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
*  file  : src/core/recall/scoring.test.ts
*  usage : unit tests for strict recall candidate scoring
*/

import assert from 'node:assert/strict';
import test from 'node:test';
import type { HydroNode } from '../../types/hydro_node.js';
import { default_strict_scoring_weights, score_candidate, type ScoringContext } from './scoring.js';

const day_ms = 86_400_000;
const at = 1_000 * day_ms;

const node = (id: string, overrides: {
    canonical?: string;
    summary?: string;
    semantic?: number[] | null;
    observed_at?: number;
    confidence?: number;
    salience?: number;
    grounding_score?: number;
    source_ids?: string[];
    extraction_method?: string;
    source_trace?: unknown[];
    resolved_entities?: { name: string }[];
} = {}) => ({
    id,
    content_hash: `h-${id}`,
    content: { raw: overrides.canonical ?? `memory about ${id}`, canonical: overrides.canonical ?? `memory about ${id}`, canonical_text: overrides.canonical ?? `memory about ${id}`, summary: overrides.summary ?? '', claims: [] },
    facets: { emotional: null, procedural: null },
    world: { world_id: 'w1', parent_world_id: null, zone: 'endocortex', scope_path: [] },
    temporal: { valid_from: 0, valid_to: null, observed_at: overrides.observed_at ?? at - day_ms, recorded_at: at - day_ms, superseded_at: null },
    contract: { use_for_reasoning: true, requires_grounding: false, expires_if_unconfirmed: false, max_valid_duration: null, source_required: false, use_for_associative_recall: true, privacy_level: 'public', source_permission: null },
    grounding: { worlddb_ref: null, source_ids: overrides.source_ids ?? ['src1'], grounding_score: overrides.grounding_score ?? 0.5 },
    state: { status: 'active', confidence: overrides.confidence ?? 0.9, salience: overrides.salience ?? 0.5, activation: 0.5 },
    vectors: { semantic: overrides.semantic === undefined ? [1, 0] : overrides.semantic, type_vector: null, world_vector: null },
    provenance: { created_by: 'u1', extraction_method: overrides.extraction_method ?? 'manual', source_trace: overrides.source_trace ?? ['trace'] },
    metadata: { resolved_entities: overrides.resolved_entities ?? [] },
}) as unknown as HydroNode;

const ctx = (overrides: Partial<ScoringContext> = {}): ScoringContext => ({
    at,
    query_terms: ['deploy', 'window'],
    query_vector: [1, 0],
    resolved_entities: [],
    contradiction_pressure: 0,
    ...overrides,
});

test('lexical overlap raises lexical_score and the weighted total', () => {
    const matching = score_candidate(node('a', { canonical: 'deploy window opens tuesday' }), ctx());
    const unrelated = score_candidate(node('b', { canonical: 'gardening tips for roses' }), ctx());
    assert.ok(matching.lexical_score > unrelated.lexical_score);
    assert.ok(matching.score > unrelated.score);
});

test('empty query terms and entities score neutral 0.5 channels', () => {
    const scored = score_candidate(node('a'), ctx({ query_terms: [], resolved_entities: [] }));
    assert.equal(scored.lexical_score, 0.5);
    assert.equal(scored.entity_match, 0.5);
});

test('dimension-matched semantic vectors raise semantic_similarity; mismatched vectors score zero', () => {
    const same = score_candidate(node('a', { semantic: [1, 0] }), ctx({ query_vector: [1, 0] }));
    const orthogonal = score_candidate(node('b', { semantic: [0, 1] }), ctx({ query_vector: [1, 0] }));
    const mismatched = score_candidate(node('c', { semantic: [1, 0, 0] }), ctx({ query_vector: [1, 0] }));
    assert.ok(same.semantic_similarity > orthogonal.semantic_similarity);
    assert.equal(mismatched.semantic_similarity, 0);
});

test('contradiction pressure subtracts from the score and clamps to [0,1]', () => {
    const clean = score_candidate(node('a'), ctx({ contradiction_pressure: 0 }));
    const pressured = score_candidate(node('a'), ctx({ contradiction_pressure: 1 }));
    assert.ok(pressured.score < clean.score);
    assert.equal(pressured.contradiction_pressure, 1);
    const over = score_candidate(node('a'), ctx({ contradiction_pressure: 5 }));
    assert.equal(over.contradiction_pressure, 1);
});

test('older observations decay temporal_relevance and grow staleness', () => {
    const fresh = score_candidate(node('a', { observed_at: at - day_ms }), ctx());
    const old = score_candidate(node('b', { observed_at: at - 400 * day_ms }), ctx());
    assert.ok(fresh.temporal_relevance > old.temporal_relevance);
    assert.ok(old.staleness > fresh.staleness);
    assert.ok(old.score < fresh.score);
});

test('custom weights isolate a single channel', () => {
    const weights = { ...default_strict_scoring_weights, vector: 1, lexical: 0, entity: 0, temporal: 0, confidence: 0, grounding: 0, provenance: 0, utility: 0, contradiction: 0, staleness: 0 };
    const scored = score_candidate(node('a', { semantic: [1, 0] }), ctx({ query_vector: [1, 0] }), weights);
    assert.ok(Math.abs(scored.score - scored.semantic_similarity) < 1e-9);
});

test('provenance quality ranks manual above synthetic and penalizes missing traces', () => {
    const manual = score_candidate(node('a', { extraction_method: 'manual' }), ctx());
    const synthetic = score_candidate(node('b', { extraction_method: 'synthetic' }), ctx());
    const traceless = score_candidate(node('c', { extraction_method: 'manual', source_trace: [] }), ctx());
    assert.ok(manual.provenance_quality > synthetic.provenance_quality);
    assert.ok(traceless.provenance_quality < manual.provenance_quality);
});

test('resolved entity terms must fully match for entity_match credit', () => {
    const hit = score_candidate(node('a', { canonical: 'deploy window managed by alice' }), ctx({ resolved_entities: ['Alice'] }));
    const miss = score_candidate(node('b', { canonical: 'deploy window managed by bob' }), ctx({ resolved_entities: ['Alice'] }));
    assert.ok(hit.entity_match > miss.entity_match);
});
