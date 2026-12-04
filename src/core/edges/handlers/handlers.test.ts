/*
*      __                      __  ___
*     / /   ____  ____  ____ _/  |/  /__  ____ ___  ____  _______  __
*    / /   / __ `/ __ `/ __ `/ /|_/ / _ / __ `__ / __ / ___/ / / /
*   / /___/ /_/ / / / / /_/ / /  / /  __/ / / / / / /_/ / /  / /_/ /
*  /_____/\____/_/ /_//____/_/   \__, /
*                      /____/                                 /____/
*
*  cavira oss (c) 2026  -  nullure (c) 2026
*  ----------------------------------------------------------
*  file  : src/core/edges/handlers/handlers.test.ts
*  usage  : verifies grounds and semantic_shift edge handlers
*/

import assert from 'node:assert/strict';
import test from 'node:test';
import type { HydroEdge } from '../../types/hydro_edge.js';
import type { EdgeContext } from '../edge_context.js';
import { grounds_handler } from './grounds.js';
import { semantic_shift_handler } from './semantic_shift.js';

const edge = (from: string, to: string, params: Record<string, unknown> = {}): HydroEdge => ({
    from, to, confidence: 0.8, weight: 1,
    handler: { params },
}) as unknown as HydroEdge;

const context_with = (nodes: Record<string, { grounding_score?: number; source_ids?: string[] }>) => {
    const grounding_updates: Array<{ id: string; patch: Record<string, unknown> }> = [];
    const shifts: Array<{ from: string; to: string; note: string }> = [];
    const ctx = {
        get_node: (id: string) => ({
            id,
            grounding: {
                grounding_score: nodes[id]?.grounding_score ?? 0,
                source_ids: nodes[id]?.source_ids ?? [],
                worlddb_ref: null,
            },
        }),
        update_node_grounding: (id: string, patch: Record<string, unknown>) => grounding_updates.push({ id, patch }),
        record_semantic_shift: (from: string, to: string, note: string) => shifts.push({ from, to, note }),
    } as unknown as EdgeContext;
    return { ctx, grounding_updates, shifts };
};

test('grounds_handler raises grounding score toward 1 and records the world source', () => {
    const { ctx, grounding_updates } = context_with({ memory: { grounding_score: 0.5 } });
    const outcome = grounds_handler.run(edge('memory', 'world-1'), ctx);
    const patch = grounding_updates[0].patch as { grounding_score: number; source_ids: string[] };
    // evidence = clamp01(0.8*1) = 0.8; updated = 0.5 + 0.5*0.8 = 0.9
    assert.ok(Math.abs(patch.grounding_score - 0.9) < 1e-9);
    assert.deepEqual(patch.source_ids, ['world-1']);
    assert.deepEqual(outcome.affected_node_ids, ['memory']);
});

test('grounds_handler does not duplicate an already-recorded source id', () => {
    const { ctx, grounding_updates } = context_with({ memory: { source_ids: ['world-1'] } });
    grounds_handler.run(edge('memory', 'world-1'), ctx);
    assert.deepEqual((grounding_updates[0].patch as { source_ids: string[] }).source_ids, ['world-1']);
});

test('semantic_shift_handler records the shift with a custom or default note', () => {
    const { ctx, shifts } = context_with({});
    const outcome = semantic_shift_handler.run(edge('a', 'b', { note: 'api changed' }), ctx);
    assert.deepEqual(shifts, [{ from: 'a', to: 'b', note: 'api changed' }]);
    assert.deepEqual(outcome.affected_node_ids, ['a', 'b']);

    semantic_shift_handler.run(edge('a', 'b'), ctx);
    assert.equal(shifts[1].note, 'meaning drift');
});
