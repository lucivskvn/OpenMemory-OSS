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
*  file  : src/core/recall/response.test.ts
*  usage : checks recall hit shaping, compact recall, and vector stripping
*/

import assert from 'node:assert/strict';
import test from 'node:test';
import type { HydroNode } from '../../types/hydro_node.js';
import { compact_recall, recall_hits, strip_vectors_replacer } from './response.js';

const node = (id: string, raw: string, summary = '') => ({
    id,
    content_hash: `h-${id}`,
    content: { raw, canonical: raw, summary },
    facets: {},
    world: { world_id: 'w', parent_world_id: null, zone: 'endocortex', scope_path: [] },
    temporal: { valid_from: 0, valid_to: null, observed_at: 42, recorded_at: 0, superseded_at: null },
    contract: {},
    grounding: { worlddb_ref: 'ref', source_ids: [], grounding_score: 0.7 },
    state: { status: 'active' },
    vectors: { semantic: [0.1], type_vector: null, world_vector: null },
    provenance: { created_by: 'u1', source_trace: [{ ref: 'src:1' }] },
    metadata: {},
}) as unknown as HydroNode;

test('strip_vectors_replacer removes vectors keys and keeps everything else', () => {
    assert.equal(strip_vectors_replacer('vectors', [1, 2]), undefined);
    assert.equal(strip_vectors_replacer('id', 'n1'), 'n1');
    assert.equal(strip_vectors_replacer('vectors', undefined), undefined);
});

test('recall_hits maps items with score precedence and summary-over-raw text', () => {
    const scored = { node: node('a', 'raw text', 'summary text'), score: 0.9 };
    const grounded = { node: node('b', 'raw b'), grounding_score: 0.4 };
    const timeline_entry = { node: node('c', 'raw c', ''), is_current: true };
    const hits = recall_hits({ items: [scored, grounded] } as never);
    assert.equal(hits[0].score, 0.9);
    assert.equal(hits[0].text, 'summary text');
    assert.equal(hits[1].score, 0.4);
    assert.equal(hits[0].citation, 'src:1');
    assert.equal(hits[0].grounded, true);

    const timeline_hits = recall_hits({ timeline: { entries: [timeline_entry, { node: node('d', 'x'), is_current: false }] } } as never);
    assert.equal(timeline_hits[0].score, 1);
    assert.equal(timeline_hits[1].score, 0.5);
});

test('recall_hits respects the limit and observed_at passthrough', () => {
    const result = { items: [node('a', 'a'), node('b', 'b'), node('c', 'c')].map((n) => ({ node: n, score: 1 })) } as never;
    const hits = recall_hits(result, 2);
    assert.equal(hits.length, 2);
    assert.equal(hits[0].observed_at, 42);
});

test('compact_recall uses the packet context when present and builds one for timelines', () => {
    const with_context = {
        items: [{ node: node('a', 'raw'), score: 1 }],
        context: { text: 'ctx', tokens_used: 3, budget: 10 },
    } as never;
    const compact = compact_recall(with_context);
    assert.equal(compact.context.text, 'ctx');
    assert.equal(compact.hits.length, 1);
    assert.deepEqual(Object.keys(compact.hits[0]).sort(), ['id', 'observed_at', 'score', 'status', 'text']);

    const timeline_only = {
        timeline: { entries: [{ node: node('t', 'timeline text'), is_current: true }] },
    } as never;
    const built = compact_recall(timeline_only, 4, 128);
    assert.ok(built.context.text.includes('timeline text'));
    assert.equal(built.hits[0].id, 't');
});
