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
*  file  : src/core/recall/recall_planner.test.ts
*  usage : checks temporal preference parsing, intent extraction, and world planning
*/

import assert from 'node:assert/strict';
import test from 'node:test';
import { parse_query_intent, parse_temporal_preference, plan_strict_recall, type RecallDeps } from './recall_planner.js';

test('parse_temporal_preference detects latest and earliest cues and conflicts', () => {
    assert.equal(parse_temporal_preference('what is my latest preference'), 'latest');
    assert.equal(parse_temporal_preference('what did I originally choose'), 'earliest');
    assert.equal(parse_temporal_preference('what is my preference'), null);
    assert.equal(parse_temporal_preference('latest vs first'), null);
    assert.equal(parse_temporal_preference(''), null);
});

test('parse_query_intent extracts tokens, explicit and capitalized entity names', () => {
    const intent = parse_query_intent({ text: 'what does Alice prefer about New York', now: 0 });
    assert.ok(intent.terms.includes('alice'));
    assert.ok(intent.entity_names.includes('Alice'));
    assert.ok(intent.entity_names.includes('New'));
    assert.ok(intent.entity_names.includes('York'));
    const explicit = parse_query_intent({ text: 'preferences', now: 0, entity_names: ['Alice'] });
    assert.deepEqual(explicit.entity_names, ['Alice']);
    const deduped = parse_query_intent({ text: 'Alice likes Alice', now: 0, entity_names: ['Alice'] });
    assert.deepEqual(deduped.entity_names, ['Alice']);
});

test('plan_strict_recall resolves entity names through the resolver and prefers canonical names', () => {
    const deps: RecallDeps = {
        index: { active_nodes: () => [] } as never,
        resolver: {
            canonical_id_for: (name: string) => name === 'Alice' ? 'e1' : undefined,
            get_entity: (id: string) => id === 'e1' ? { canonical_name: 'Alice Smith' } : undefined,
        } as never,
    };
    const plan = plan_strict_recall({ text: 'what does Alice like', now: 0 }, deps);
    assert.deepEqual(plan.resolved_entities, ['Alice Smith']);
    const unknown = plan_strict_recall({ text: 'what does Bob like', now: 0 }, deps);
    assert.deepEqual(unknown.resolved_entities, ['Bob']);
});

test('plan_strict_recall scopes world_ids only when world_id and world_graph are both present', () => {
    const graph = { query_world_subtree: () => ({ world_ids: ['w1', 'w2'] }) } as never;
    const deps: RecallDeps = { index: { active_nodes: () => [] } as never, world_graph: graph };
    assert.deepEqual(plan_strict_recall({ text: 'x', now: 0, world_id: 'w1' }, deps).world_ids, ['w1', 'w2']);
    assert.equal(plan_strict_recall({ text: 'x', now: 0 }, deps).world_ids, null);
    assert.equal(plan_strict_recall({ text: 'x', now: 0, world_id: 'w1' }, { index: { active_nodes: () => [] } as never }).world_ids, null);
});
