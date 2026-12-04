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
*  file  : src/connectors/docs/docs_mapper.test.ts
*  usage  : verifies markdown documents map to worlds, section nodes, and edges
*/

import assert from 'node:assert/strict';
import test from 'node:test';
import type { connector_map_context, ConnectorSyncItem } from '../../core/connector_contracts/source_event.js';
import type { SourceDocument } from '../../core/connector_contracts/source_document.js';
import { map_docs_to_hydrograph } from './docs_mapper.js';

const document = (content: string, overrides: Partial<SourceDocument> = {}): SourceDocument => ({
    id: 'doc-1',
    source_type: 'docs',
    external_id: 'ext-1',
    url: 'https://docs.example.com/page',
    title: 'Handbook',
    author: null,
    created_at: 1000,
    updated_at: 2000,
    fetched_at: 3000,
    content,
    metadata: {},
    permissions: { scope: 'private', user_ids: [], team_ids: [], project_ids: [], source_id: null, inherited: false, raw: {} },
    version: 'v1',
    checksum: 'sum-1',
    ...overrides,
});

const item = (event: ConnectorSyncItem['event'], doc: SourceDocument | null): ConnectorSyncItem => ({
    id: `item-${event}`,
    source_type: 'docs',
    external_id: doc?.external_id ?? 'ext-1',
    event,
    recorded_at: 4000,
    ref: {
        source_type: 'docs',
        external_id: 'ext-1',
        kind: 'document',
        title: doc?.title ?? 'Handbook',
        url: 'https://docs.example.com/page',
        parent_external_id: null,
        version: doc?.version ?? 'v1',
        checksum: doc?.checksum ?? 'sum-1',
        updated_at: doc?.updated_at ?? 2000,
        metadata: {},
    },
    document: doc,
    previous_checksum: null,
    metadata: {},
});

const context = (): connector_map_context => ({
    connector_id: 'docs',
    source_type: 'docs',
    now: 5000,
    previous: null,
    default_permission: { scope: 'private', user_ids: [], team_ids: [], project_ids: [], source_id: null, inherited: false, raw: {} },
});

test('created document produces a world, document node, and section nodes with contains edges', async () => {
    const plan = await map_docs_to_hydrograph('docs', item('created', document('# Title\n\n## Details\nSome text.\n')), context());
    assert.equal(plan.worlds_to_create.length, 1);
    assert.equal(plan.worlds_to_create[0].key, 'document:ext-1');
    const keys = plan.nodes_to_create.map((node) => node.key);
    assert.ok(keys.includes('document'));
    assert.ok(keys.some((key) => key.startsWith('section:')));
    assert.equal(plan.nodes_to_create[0].title, 'Handbook');
    assert.ok(plan.edges_to_create.some((edge) => edge.type === 'contains'));
});

test('updated documents emit update actions against the previous checksum', async () => {
    const plan = await map_docs_to_hydrograph('docs', item('updated', document('# T\n\nbody', { checksum: 'sum-2' })), {
        ...context(),
        previous: { checksum: 'sum-1', node_ids: ['old-node-1'], version: 'v1' },
    });
    assert.deepEqual(plan.deletion_or_supersession_actions, [{
        type: 'supersede',
        target_node_id: 'old-node-1',
        replacement_node_key: 'document',
        external_id: 'ext-1',
        recorded_at: 4000,
        reason: 'external source updated',
    }]);
});

test('deleted items produce a deletion plan without requiring a document', async () => {
    const plan = await map_docs_to_hydrograph('docs', item('deleted', null), {
        ...context(),
        previous: { checksum: 'sum-1', node_ids: ['old-node-1'], version: 'v1' },
    });
    assert.deepEqual(plan.deletion_or_supersession_actions, [{
        type: 'source_deleted',
        target_node_id: 'old-node-1',
        replacement_node_key: null,
        external_id: 'ext-1',
        recorded_at: 4000,
        reason: 'external source deleted',
    }]);
    assert.deepEqual(plan.warnings, []);
});

test('items without a fetched document fail loudly', async () => {
    await assert.rejects(
        map_docs_to_hydrograph('docs', item('created', null), context()),
        /has no fetched document/,
    );
});
