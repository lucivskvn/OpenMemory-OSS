/*
*      __                      __  ___
*     / /   ____  ____  ____ _/  |/  /__  ____ ___  ____  _______  __
*    / /   / __ `/ __ `/ __ `/ /|_/ / _ / __ `__ / __ / ___/ / / /
*   / /___/ /_/ / / / / /_/ / /  / /  __/ / / / / / /_/ / /  / /_/ /
*  /_____/\____/_/ /_/\__, /_/  /_/\___/_/ /_/ /_/\____/_/   \__, /
*                      /____/                                 /____/
*
*  cavira oss (c) 2026  -  nullure (c) 2026
*  ----------------------------------------------------------
*  file  : src/core/project/project_conventions.test.ts
*  usage  : verifies convention extraction from project state nodes
*/

import assert from 'node:assert/strict';
import test from 'node:test';
import type { long_memory } from '../create_memory.js';
import type { HydroNode } from '../types/hydro_node.js';
import type { ProjectWorld } from './project_world.js';
import { project_state } from './project_state.js';
import { get_project_conventions } from './project_conventions.js';

const convention_node = (id: string, raw: string, status: string, superseded_at: number | null, source_ref?: string): HydroNode => ({
    id,
    content: { raw },
    provenance: { source_trace: source_ref ? [{ ref: source_ref }] : [] },
    state: { status },
    temporal: { superseded_at },
}) as unknown as HydroNode;

const memory_with = (nodes: Record<string, HydroNode | null>) => ({
    explain: async (id: string) => ({ id, node: nodes[id] ?? null, incoming_edges: [], outgoing_edges: [], ingest: null }),
}) as unknown as long_memory;

test('get_project_conventions maps explained nodes to convention records', async () => {
    const state = new project_state({} as ProjectWorld);
    state.convention_nodes.add('conv-1');
    state.convention_nodes.add('conv-2');
    state.convention_nodes.add('conv-missing');

    const memory = memory_with({
        'conv-1': convention_node('conv-1', 'always run tests first', 'active', null, 'docs/conventions.md'),
        'conv-2': convention_node('conv-2', 'old rule', 'superseded', 123),
    });

    const conventions = await get_project_conventions(memory, state);
    assert.equal(conventions.length, 2, 'nodes that explain to nothing are skipped');

    const active = conventions.find((item) => item.memory_id === 'conv-1');
    assert.equal(active?.convention, 'always run tests first');
    assert.equal(active?.source, 'docs/conventions.md');
    assert.equal(active?.current, true);

    const stale = conventions.find((item) => item.memory_id === 'conv-2');
    assert.equal(stale?.current, false, 'superseded nodes are not current');
});

test('get_project_conventions reports null source and non-active status correctly', async () => {
    const state = new project_state({} as ProjectWorld);
    state.convention_nodes.add('conv-x');
    const memory = memory_with({
        'conv-x': convention_node('conv-x', 'draft rule', 'candidate', null),
    });
    const [convention] = await get_project_conventions(memory, state);
    assert.equal(convention.source, null);
    assert.equal(convention.current, false);
});

test('get_project_conventions returns an empty list for a state without conventions', async () => {
    const conventions = await get_project_conventions(memory_with({}), new project_state({} as ProjectWorld));
    assert.deepEqual(conventions, []);
});
