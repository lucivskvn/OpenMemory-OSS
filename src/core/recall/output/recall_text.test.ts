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
*  file  : src/core/recall/recall_text.test.ts
*  usage : checks recall token normalization, speaker splitting, and vector prep
*/

import assert from 'node:assert/strict';
import test from 'node:test';
import type { HydroNode } from '../../types/hydro_node.js';
import {
    canonical_entity_names,
    normalize_recall_token,
    recall_document,
    recall_tokens,
    recall_vector,
    strict_recall_document,
    strict_recall_tokens,
    subject_recall_document,
} from './recall_text.js';

const node = (content: Partial<HydroNode['content']> = {}, metadata: Record<string, unknown> = {}) => ({
    id: 'n1',
    content_hash: 'h',
    content: { raw: '', canonical: '', summary: '', ...content },
    facets: {},
    world: { world_id: 'w', parent_world_id: null, zone: 'endocortex', scope_path: [] },
    temporal: { valid_from: 0, valid_to: null, observed_at: 0, recorded_at: 0, superseded_at: null },
    contract: {},
    grounding: { worlddb_ref: null, source_ids: [], grounding_score: 0 },
    state: {},
    vectors: { semantic: null, type_vector: null, world_vector: null },
    provenance: {},
    metadata,
}) as unknown as HydroNode;

test('normalize_recall_token stems suffixes and protects short, stopword, and sibilant forms', () => {
    assert.equal(normalize_recall_token('running'), 'run');
    assert.equal(normalize_recall_token('played'), 'play');
    assert.equal(normalize_recall_token('stories'), 'story');
    assert.equal(normalize_recall_token('quickly'), 'quick');
    assert.equal(normalize_recall_token('cats'), 'cat');
    assert.equal(normalize_recall_token('class'), 'class');
    assert.equal(normalize_recall_token('the'), 'the');
    assert.equal(normalize_recall_token('cat'), 'cat');
    assert.equal(normalize_recall_token('123'), '123');
});

test('recall_tokens drops stopwords and normalizes; strict_recall_tokens keeps both raw', () => {
    assert.deepEqual(recall_tokens('The Cats are running'), recall_tokens('cats running'));
    assert.ok(!recall_tokens('the quick brown fox').includes('the'));
    assert.ok(strict_recall_tokens('The Cats').includes('the'));
    assert.ok(strict_recall_tokens('The Cats').includes('cats'));
});

test('canonical_entity_names extracts only string names from resolved_entities', () => {
    const names = canonical_entity_names(node({}, {
        resolved_entities: [{ name: 'Alice' }, { name: 'Bob' }, {}, { name: 42 }, 'Carol'],
    }));
    assert.deepEqual(names.sort(), ['Alice', 'Bob']);
    assert.deepEqual(canonical_entity_names(node()), []);
});

test('recall_document separates speaker terms from body terms and includes entities once', () => {
    const doc = recall_document(node({
        canonical: 'Alice: I prefer tea over coffee',
        summary: 'tea preference',
    }, {
        speaker: 'alice',
        resolved_entities: [{ name: 'Tea' }],
    }));
    assert.equal(doc.speaker_terms.size, 1);
    assert.ok(doc.terms.includes('prefer'));
    assert.ok(doc.terms.includes('tea'));
    assert.ok(!doc.terms.includes('alic'));
});

test('recall_document treats long or punctuated speaker prefixes as body text', () => {
    const doc = recall_document(node({ canonical: 'Dr. Smith said hello there' }));
    assert.equal(doc.speaker_terms.size, 0);
    const labeled = recall_document(node({ canonical: 'Bob Smith: hello there' }));
    assert.ok(labeled.speaker_terms.size > 0);
});

test('strict and subject documents cover canonical, summary, and entities', () => {
    const strict = strict_recall_document(node({ canonical: 'Tea Time', summary: 'drink' }, { resolved_entities: [{ name: 'Alice' }] }));
    assert.ok(strict.terms.has('tea'));
    assert.ok(strict.terms.has('alice'));
    const subject = subject_recall_document(node({ canonical: 'Tea Time', summary: 'drink' }));
    assert.ok(subject.terms.has('tea'));
});

test('recall_vector returns null for empty input and computes the L2 norm', () => {
    assert.equal(recall_vector(null), null);
    assert.equal(recall_vector([]), null);
    const input = [3, 4];
    const vector = recall_vector(input)!;
    assert.equal(vector.norm, 5);
    assert.equal(recall_vector(input), vector);
    assert.notEqual(recall_vector([3, 4]), vector);
});
