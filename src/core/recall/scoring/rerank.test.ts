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
*  file  : src/core/recall/rerank.test.ts
*  usage : checks calendar windows, rerank features, and evidence attribution
*/

import assert from 'node:assert/strict';
import test from 'node:test';
import type { HydroNode } from '../../types/hydro_node.js';
import { recall_document } from '../output/recall_text.js';
import {
    calendar_relevance,
    default_rerank_weights,
    evidence_adjustment,
    evidence_support,
    order_evidence,
    prepare_evidence_query,
    prepare_rerank_query,
    query_calendar_window,
    rerank_features,
    rerank_score,
} from './rerank.js';

const node = (raw: string, metadata: Record<string, unknown> = {}, observed_at = Date.UTC(2026, 5, 15)) => ({
    id: 'n1',
    content_hash: 'h',
    content: { raw, canonical: raw, summary: '' },
    facets: {},
    world: { world_id: 'w', parent_world_id: null, zone: 'endocortex', scope_path: [] },
    temporal: { valid_from: observed_at, valid_to: null, observed_at, recorded_at: observed_at, superseded_at: null },
    contract: {},
    grounding: { worlddb_ref: null, source_ids: [], grounding_score: 0 },
    state: {},
    vectors: { semantic: null, type_vector: null, world_vector: null },
    provenance: {},
    metadata,
}) as unknown as HydroNode;

test('query_calendar_window parses a single explicit date and rejects ambiguous queries', () => {
    const window = query_calendar_window('what happened on March 3, 2026');
    assert.deepEqual(window, { from: Date.UTC(2026, 2, 3), to: Date.UTC(2026, 2, 4) });
    const month = query_calendar_window('what happened in March 2026');
    assert.deepEqual(month, { from: Date.UTC(2026, 2, 1), to: Date.UTC(2026, 3, 1) });
    assert.equal(query_calendar_window('between March 1 2026 and April 1 2026'), null);
    assert.equal(query_calendar_window('March 3 2026 and April 4 2026'), null);
    assert.equal(query_calendar_window('February 30 2026'), null);
    assert.equal(query_calendar_window('no date here'), null);
});

test('calendar_relevance scores explicit mentions, relative dates, and in-window observations', () => {
    const window = query_calendar_window('June 2026')!;
    assert.equal(calendar_relevance(window, node('met on June 10, 2026', {}, Date.UTC(2020, 0, 1))), 1);
    assert.equal(calendar_relevance(window, node('nothing dated', {}, Date.UTC(2026, 5, 15))), 0.75);
    assert.equal(calendar_relevance(window, node('nothing dated', {}, Date.UTC(2020, 0, 1))), 0);
    assert.equal(calendar_relevance(null, node('x', {}, Date.UTC(2026, 5, 15))), 0);
    const may = query_calendar_window('May 2026')!;
    assert.equal(calendar_relevance(may, node('stuff from last month', {}, Date.UTC(2026, 5, 15))), 1);
});

test('rerank_features measures term coverage and bigram phrase overlap', () => {
    const document = recall_document(node('the quick brown fox jumps'));
    const query = prepare_rerank_query(['quick', 'fox', 'missing']);
    const features = rerank_features(query.terms, query.pairs, document);
    assert.ok(features.coverage > 0 && features.coverage < 1);
    const phrase_query = prepare_rerank_query(['quick', 'brown']);
    const phrase_features = rerank_features(phrase_query.terms, phrase_query.pairs, document);
    assert.equal(phrase_features.phrase, 1);
    assert.deepEqual(rerank_features([], new Set(), document), { coverage: 0, phrase: 0 });
});

test('rerank_score adds weighted coverage and phrase bonuses to the base score', () => {
    const features = { coverage: 1, phrase: 0.5 };
    assert.equal(rerank_score(0.4, features, { coverage: 0.1, phrase: 0.2 }), 0.4 + 0.1 + 0.1);
    assert.equal(rerank_score(0.4, features, default_rerank_weights), 0.4 + 0.18 * 1 + 0.12 * 0.5);
});

test('prepare_evidence_query detects first-person, named subjects, exclusions, and aggregates', () => {
    assert.equal(prepare_evidence_query('what do I prefer', [node('x')]).subject, 'user');
    const named = prepare_evidence_query('what does Alice like', [node('Alice: I like tea', { speaker: 'Alice' })]);
    assert.equal(named.subject, 'alice');
    assert.ok(named.aggregate);
    const excluded = prepare_evidence_query('what did I eat besides pizza', [node('x')]);
    assert.ok(excluded.excluded.has('pizza'));
    assert.equal(excluded.subject, 'user');
    const list = prepare_evidence_query('list my activities', [node('x')]);
    assert.ok(list.aggregate);
});

test('evidence_support scores attribution, assertions, and exclusions', () => {
    const query = prepare_evidence_query('what does Alice like', [node('Alice: I like tea. I enjoy books.', { speaker: 'Alice' })]);
    const support = evidence_support(query, node('Alice: I like tea. I enjoy books.', { speaker: 'Alice' }));
    assert.equal(support.attribution, 1);
    assert.equal(support.assertion, 1);
    assert.equal(support.excluded_only, false);

    const excluded_query = prepare_evidence_query('what does Alice eat besides tea', [node('x', { speaker: 'Alice' })]);
    const tea_node = node('Alice: I like tea.', { speaker: 'Alice' });
    const excluded_support = evidence_support(excluded_query, tea_node);
    assert.equal(excluded_support.excluded_only, true);

    const stranger = node('Bob: I like tea.', { speaker: 'Bob' });
    assert.equal(evidence_support(query, stranger).attribution, -1);
});

test('order_evidence keeps score order and promotes counterevidence into the head', () => {
    const low = { node: node('a'), score: 0.1 };
    const mid = { node: node('b'), score: 0.5 };
    const high = { node: node('c'), score: 0.9 };
    const query = prepare_evidence_query('what do I prefer', [low.node]);
    assert.deepEqual(order_evidence([low, high, mid], query), [high, mid, low]);
    const lowest = { node: node('d'), score: 0.1 };
    const promoted = order_evidence([low, mid, high, lowest], query, lowest);
    assert.equal(promoted[2], lowest);
    assert.equal(promoted.length, 4);
});

test('evidence_adjustment weights attribution, assertion, and exclusions', () => {
    const weights = { attribution: 1, assertion: 1, excluded_only: 1, derivation: 1 };
    assert.equal(evidence_adjustment({ attribution: 1, assertion: 1, excluded_only: false }, weights), 2);
    assert.equal(evidence_adjustment({ attribution: -1, assertion: 0, excluded_only: true }, weights), -2);
});
