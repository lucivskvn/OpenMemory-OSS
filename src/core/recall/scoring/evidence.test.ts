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
*  file  : src/core/recall/evidence.test.ts
*  usage : checks memory status, speaker, and evidence text rendering
*/

import assert from 'node:assert/strict';
import test from 'node:test';
import type { HydroNode, NodeClaim } from '../../types/hydro_node.js';
import { memory_evidence_of, memory_evidence_text, memory_speaker_of, memory_status_of } from './evidence.js';

const claim = (statement: string): NodeClaim => ({ kind: 'fact', statement, subject: 's', predicate: 'p', object: 'o', topic: 't' });

const node = (raw: string, overrides: {
    summary?: string; claims?: NodeClaim[]; speaker?: string; role?: string;
    superseded_at?: number | null; status?: string; observed_at?: number;
} = {}) => ({
    id: 'n1',
    content_hash: 'h',
    content: { raw, canonical: raw, summary: overrides.summary ?? '', claims: overrides.claims },
    facets: {},
    world: { world_id: 'w', parent_world_id: null, zone: 'endocortex', scope_path: [] },
    temporal: {
        valid_from: 0, valid_to: null,
        observed_at: overrides.observed_at ?? Date.UTC(2026, 0, 15),
        recorded_at: 0, superseded_at: overrides.superseded_at ?? null,
    },
    contract: {},
    grounding: { worlddb_ref: null, source_ids: [], grounding_score: 0 },
    state: { status: overrides.status ?? 'active' },
    vectors: { semantic: null, type_vector: null, world_vector: null },
    provenance: { created_by: 'u1', source_trace: [] },
    metadata: {
        ...(overrides.speaker ? { speaker: overrides.speaker } : {}),
        ...(overrides.role ? { role: overrides.role } : {}),
    },
}) as unknown as HydroNode;

test('memory_status_of reports superseded and contradicted before current', () => {
    assert.equal(memory_status_of(node('x')), 'current');
    assert.equal(memory_status_of(node('x', { superseded_at: 1 })), 'superseded');
    assert.equal(memory_status_of(node('x', { status: 'superseded' })), 'superseded');
    assert.equal(memory_status_of(node('x', { status: 'contradicted' })), 'contradicted');
});

test('memory_speaker_of trims speaker or role metadata and rejects non-strings', () => {
    assert.equal(memory_speaker_of(node('x', { speaker: '  Alice  ' })), 'Alice');
    assert.equal(memory_speaker_of(node('x', { role: 'bot' })), 'bot');
    assert.equal(memory_speaker_of(node('x')), null);
    assert.equal(memory_speaker_of(node('x', { speaker: '   ' })), null);
});

test('memory_evidence_text labels date, speaker, and status and prefers raw when asked', () => {
    const labeled = memory_evidence_text(node('the raw text', { speaker: 'Alice', summary: 'a summary' }));
    assert.ok(labeled.startsWith('[2026-01-15 Alice]'));
    assert.ok(labeled.includes('the raw text') === false);
    assert.ok(memory_evidence_text(node('the raw text', { speaker: 'Alice', summary: 'a summary' }), { prefer_raw: true }).includes('the raw text'));
    const old = memory_evidence_text(node('x', { superseded_at: 1, observed_at: Date.UTC(2020, 5, 1) }));
    assert.ok(old.includes('superseded'));
});

test('claim_body prefers query-relevant claims and pulls neighbours for inferential queries', () => {
    const claims = [claim('likes tea'), claim('works at Acme'), claim('likes coffee')];
    const text = memory_evidence_text(node('raw', { claims }), { query_terms: ['tea'], prefer_raw: false, max_claims: 1 });
    assert.ok(text.includes('likes tea'));
    assert.ok(!text.includes('works at Acme'));
    const ranked = memory_evidence_text(node('raw', { claims }), { query_terms: ['tea'], prefer_raw: false });
    assert.ok(ranked.indexOf('likes tea') < ranked.indexOf('works at Acme'));
    const inferential = memory_evidence_text(node('raw', { claims }), { query_terms: ['why', 'tea'], prefer_raw: false });
    assert.ok(inferential.includes('works at Acme'));
});

test('memory_evidence_of carries id, status, speaker, and a self source_ref', () => {
    const evidence = memory_evidence_of(node('body', { speaker: 'Alice' }));
    assert.equal(evidence.id, 'n1');
    assert.equal(evidence.status, 'current');
    assert.equal(evidence.speaker, 'Alice');
    assert.deepEqual(evidence.sources, [{ id: 'n1', content_hash: 'h', source_ref: null }]);
});
