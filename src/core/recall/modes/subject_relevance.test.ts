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
*  file  : src/core/recall/subject_relevance.test.ts
*  usage : checks subject term preparation and node relevance matching
*/

import assert from 'node:assert/strict';
import test from 'node:test';
import type { HydroNode } from '../../types/hydro_node.js';
import { is_subject_relevant, prepare_subject_relevance } from './subject_relevance.js';

const node = (canonical: string, summary = '') => ({
    id: 'n1',
    content_hash: 'h',
    content: { raw: canonical, canonical, summary },
    facets: {},
    world: { world_id: 'w', parent_world_id: null, zone: 'endocortex', scope_path: [] },
    temporal: { valid_from: 0, valid_to: null, observed_at: 0, recorded_at: 0, superseded_at: null },
    contract: {},
    grounding: { worlddb_ref: null, source_ids: [], grounding_score: 0 },
    state: {},
    vectors: { semantic: null, type_vector: null, world_vector: null },
    provenance: {},
    metadata: {},
}) as unknown as HydroNode;

test('prepare_subject_relevance drops stopwords and tokenizes entity names', () => {
    const query = prepare_subject_relevance(['what', 'tea', 'the'], ['New York']);
    assert.deepEqual(query.meaningful_terms, ['tea']);
    assert.deepEqual(query.entity_terms, [['new', 'york']]);
});

test('is_subject_relevant accepts everything for an empty query', () => {
    const query = prepare_subject_relevance(['the', 'a'], []);
    assert.equal(query.meaningful_terms.length, 0);
    assert.equal(is_subject_relevant(node('anything'), query), true);
});

test('is_subject_relevant matches a meaningful term or a full entity token set', () => {
    const term_query = prepare_subject_relevance(['tea'], []);
    assert.equal(is_subject_relevant(node('I prefer tea'), term_query), true);
    assert.equal(is_subject_relevant(node('I prefer coffee'), term_query), false);

    const entity_query = prepare_subject_relevance([], ['New York']);
    assert.equal(is_subject_relevant(node('moved to New York last year'), entity_query), true);
    assert.equal(is_subject_relevant(node('moved to New Jersey'), entity_query), false);
    assert.equal(is_subject_relevant(node('lives in York'), entity_query), false);
});
