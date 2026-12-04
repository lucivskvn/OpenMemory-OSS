/*
*      __                      __  ___
*     / /   ____  ____  ____ _/  |/  /__  ____ ___  ____  _______  __
*    / /   / __ `/ __ `/ __ `/ /|_/ / _ \/ __ `__ \/ __ \/ ___/ / / /
*   / /___/ /_/ / / / / /_/ / /  / /  __/ / / / / / /_/ / /  / /_/ /
*  /_____/\____/_/ /_/\__, /_/  /_/\___/_/ /_/ /_/ /____/_/   \__, /
                     /____/
*
*  cavira oss (c) 2026  -  nullure (c) 2026
*  ----------------------------------------------------------
*  file  : src/connectors/connectors.test.ts
*  usage : checks connector plan helpers, domain mappers, and adapter sync
*/

import assert from 'node:assert/strict';
import test from 'node:test';
import type { SourceDocument, source_ref_kind } from '../core/connector_contracts/source_document.js';
import type { ConnectorSyncItem, connector_map_context, HydrographImportPlan } from '../core/connector_contracts/source_event.js';
import { public_permission } from '../core/connector_contracts/permission.js';
import { adapter_connector } from './adapter_connector.js';
import {
    add_update_actions,
    deletion_plan,
    edge,
    empty_plan,
    finalize_plan_refs,
    hash,
    node,
    stable,
    world,
} from './plan_helpers.js';
import {
    map_chat_to_hydrograph,
    map_email_to_hydrograph,
    map_issue_tracker_to_hydrograph,
    map_pdf_to_hydrograph,
    map_record_to_hydrograph,
} from './domain_mapper.js';
import type { source_adapter, source_document, source_item, source_page, source_query } from './transports/types.js';
import type { source_context } from './transports/types.js';

const document = (overrides: Partial<SourceDocument> = {}): SourceDocument => ({
    id: 'doc1',
    source_type: 'api',
    external_id: 'ext-1',
    url: 'https://example.com/x',
    title: 'Doc',
    author: 'alice',
    created_at: 100,
    updated_at: 200,
    fetched_at: 300,
    content: 'body text',
    metadata: {},
    permissions: public_permission(),
    version: 'v1',
    checksum: 'sum1',
    ...overrides,
});

const item = (overrides: Partial<ConnectorSyncItem> = {}): ConnectorSyncItem => ({
    id: 'evt1',
    source_type: 'api',
    external_id: 'ext-1',
    event: 'created',
    recorded_at: 500,
    ref: {
        source_type: 'api', external_id: 'ext-1', kind: 'document', title: 'Doc', url: null,
        parent_external_id: null, version: 'v1', checksum: 'sum1', updated_at: 200, metadata: {},
    },
    document: document(),
    previous_checksum: null,
    metadata: {},
    ...overrides,
});

const context = (overrides: Partial<connector_map_context> = {}): connector_map_context => ({
    connector_id: 'conn',
    source_type: 'api',
    now: 500,
    previous: null,
    default_permission: public_permission(),
    ...overrides,
});

test('hash is stable sha256 and stable strips encoding and truncates', () => {
    assert.equal(hash('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    assert.equal(stable('a/b c'), 'a2Fb20c');
    assert.ok(!stable('a/b c').includes('%'));
    assert.ok(stable('x'.repeat(500)).length <= 160);
});

test('world applies permission contracts and node derives timestamps and identity', () => {
    const planned_world = world('wk', 'World', 50, 'parent', { k: 1 }, public_permission());
    assert.equal(planned_world.zone, 'exocortex');
    assert.equal(planned_world.contracts.source_required, true);
    assert.equal(planned_world.contracts.expires_if_unconfirmed, true);

    const planned_node = node('conn', document(), 'nk', 'wk', 'content here');
    assert.equal(planned_node.observed_at, 200);
    assert.equal(planned_node.valid_from, 100);
    assert.equal(planned_node.recorded_at, 300);
    assert.equal(planned_node.checksum, hash('content here'));
    assert.ok(planned_node.id.startsWith('connector:conn:'));
    assert.equal(planned_node.grounding_source.kind, 'api');
    const local = node('conn', document({ source_type: 'local_file' }), 'nk', 'wk', 'x');
    assert.equal(local.grounding_source.kind, 'document');

    const explicit = node('conn', document(), 'nk', 'wk', 'x', { checksum: 'fixed', timestamp_seconds: 42, valid_to: 999 });
    assert.equal(explicit.checksum, 'fixed');
    assert.equal(explicit.timestamp_seconds, 42);
    assert.equal(explicit.valid_to, 999);
});

test('edge and empty_plan carry sync metadata and checksum fallbacks', () => {
    const e = edge('k', 'a', 'b', 'contains', 10, { page: 2 });
    assert.equal(e.confidence, 0.95);
    assert.equal(e.weight, 1);
    assert.equal(e.metadata.page, 2);

    const with_doc = empty_plan('conn', item());
    assert.equal(with_doc.checksum, 'sum1');
    const no_doc = empty_plan('conn', item({ document: null }));
    assert.equal(no_doc.checksum, 'sum1');
    const no_checksum = empty_plan('conn', item({ document: null, ref: { ...item().ref, checksum: null }, id: 'evt-x' }));
    assert.equal(no_checksum.checksum, hash('evt-x'));
});

test('add_update_actions supersedes previous nodes and deletion_plan warns when empty', () => {
    const plan = empty_plan('conn', item());
    add_update_actions(plan, context({ previous: { checksum: 'old', node_ids: ['n1', 'n2'], version: 'v0' } }), 'newkey', 'ext-1', 500);
    assert.equal(plan.deletion_or_supersession_actions.length, 2);
    assert.equal(plan.deletion_or_supersession_actions[0].type, 'supersede');
    assert.equal(plan.deletion_or_supersession_actions[0].replacement_node_key, 'newkey');

    const deleted = deletion_plan('conn', item({ event: 'deleted', document: null }), context());
    assert.equal(deleted.deletion_or_supersession_actions.length, 0);
    assert.ok(deleted.warnings[0].includes('no previously imported nodes'));

    const deleted_with_prev = deletion_plan('conn', item({ event: 'deleted', document: null }), context({ previous: { checksum: 'x', node_ids: ['n1'], version: 'v' } }));
    assert.equal(deleted_with_prev.deletion_or_supersession_actions[0].type, 'source_deleted');
    assert.equal(deleted_with_prev.warnings.length, 0);
});

test('finalize_plan_refs fills contracts, provenance, and grounding refs', () => {
    const plan = empty_plan('conn', item());
    plan.nodes_to_create.push(node('conn', document(), 'nk', 'wk', 'c'));
    finalize_plan_refs(plan, (planned) => `ref:${planned.key}`);
    assert.equal(plan.contracts.length, 1);
    assert.equal(plan.contracts[0].node_key, 'nk');
    assert.equal(plan.provenance.length, 1);
    assert.equal(plan.grounding_refs[0].ref, 'ref:nk');
});

test('map_issue_tracker_to_hydrograph builds project world, issue, comments, and transitions', async () => {
    const doc = document({
        metadata: {
            payload: {
                project: { name: 'Apollo' },
                creator: { displayName: 'alice' },
                assignee: { name: 'bob' },
                status: { name: 'In Progress' },
                comments: { nodes: [{ id: 'c1', body: 'looks good', author: { displayName: 'carol' } }] },
                changelog: { histories: [{ id: 't1', fromString: 'Todo', toString: 'Done' }] },
            },
        },
    });
    const plan = await map_issue_tracker_to_hydrograph('conn', item({ document: doc }), context());
    assert.equal(plan.worlds_to_create[0].key, 'project:Apollo');
    const issue_node = plan.nodes_to_create.find((planned) => planned.key === 'issue:ext-1');
    assert.ok(issue_node);
    assert.equal(issue_node.metadata.status, 'In Progress');
    assert.ok(plan.nodes_to_create.some((planned) => planned.key === 'comment:c1'));
    assert.ok(plan.edges_to_create.some((planned) => planned.type === 'contains' && planned.to === 'comment:c1'));
    assert.ok(plan.nodes_to_create.some((planned) => planned.metadata.status_transition === true));
    assert.ok(plan.edges_to_create.some((planned) => planned.type === 'derived_from'));
    assert.ok(plan.entities_to_resolve.length >= 3);
    assert.equal(plan.contracts.length, plan.nodes_to_create.length);

    const updated = await map_issue_tracker_to_hydrograph('conn', item({ event: 'updated', document: doc }), context({ previous: { checksum: 'old', node_ids: ['old-node'], version: 'v0' } }));
    assert.ok(updated.deletion_or_supersession_actions.some((action) => action.type === 'supersede' && action.target_node_id === 'old-node'));

    const deleted = await map_issue_tracker_to_hydrograph('conn', item({ event: 'deleted', document: null }), context());
    assert.equal(deleted.warnings.length, 1);
});

test('map_chat_to_hydrograph builds workspace and channel worlds with replies', async () => {
    const doc = document({
        metadata: {
            payload: {
                workspace_name: 'Team',
                channel_name: 'general',
                author: { display_name: 'alice' },
                replies: [{ id: 'r1', content: 'reply text', author: { display_name: 'bob' } }],
            },
        },
    });
    const plan = await map_chat_to_hydrograph('conn', item({ document: doc }), context());
    assert.deepEqual(plan.worlds_to_create.map((planned) => planned.key), ['workspace:Team', 'channel:general']);
    assert.equal(plan.worlds_to_create[1].parent_key, 'workspace:Team');
    const message = plan.nodes_to_create.find((planned) => planned.key === 'message:ext-1');
    assert.ok(message);
    assert.ok(plan.nodes_to_create.some((planned) => planned.key === 'reply:r1'));
    assert.ok(plan.edges_to_create.some((planned) => planned.type === 'contains'));
});

test('map_email_to_hydrograph groups by mailbox and thread with participant entities', async () => {
    const doc = document({
        metadata: { mailbox: 'INBOX', thread_id: 'th-1', to: ['bob@x.com'], cc: ['carol@x.com'] },
    });
    const plan = await map_email_to_hydrograph('conn', item({ document: doc }), context());
    assert.deepEqual(plan.worlds_to_create.map((planned) => planned.key), ['mailbox:INBOX', 'thread:th-1']);
    const email_node = plan.nodes_to_create[0];
    const participant_names = email_node.entities.map((entity) => entity.name);
    assert.ok(participant_names.includes('alice'));
    assert.ok(participant_names.includes('bob@x.com'));
    assert.ok(participant_names.includes('carol@x.com'));
});

test('map_pdf_to_hydrograph emits a root node and one node per page', async () => {
    const doc = document({
        metadata: { pages: [{ page: 1, text: 'first page' }, { page: 2, text: 'second page' }, { page: 3, text: '' }] },
    });
    const plan = await map_pdf_to_hydrograph('conn', item({ document: doc }), context());
    assert.equal(plan.worlds_to_create[0].key, 'pdf:ext-1');
    assert.ok(plan.nodes_to_create.some((planned) => planned.key === 'pdf' && planned.metadata.pdf_root === true));
    const pages = plan.nodes_to_create.filter((planned) => planned.key.startsWith('page:'));
    assert.equal(pages.length, 2);
    assert.ok(plan.edges_to_create.every((planned) => planned.type === 'contains'));
});

test('map_record_to_hydrograph links parent records and marks collection worlds', async () => {
    const doc = document({ metadata: { collection: 'users', parent_external_id: 'parent-9' } });
    const plan = await map_record_to_hydrograph('conn', item({ document: doc }), context());
    assert.equal(plan.worlds_to_create[0].key, 'collection:users');
    assert.ok(plan.nodes_to_create.some((planned) => planned.key === 'parent:parent-9' && planned.metadata.reference === true));
    assert.ok(plan.edges_to_create.some((planned) => planned.type === 'refers_to' && planned.to === 'parent:parent-9'));
});

test('mappers throw when a non-deleted item has no document', async () => {
    await assert.rejects(map_chat_to_hydrograph('conn', item({ document: null }), context()), /no document/);
});

// --- adapter_connector -------------------------------------------------

const source_item_fixture = (overrides: Partial<source_item> = {}): source_item => ({
    id: 'f1',
    source: 'test',
    kind: 'file',
    name: 'file.txt',
    uri: 'https://x/f1',
    path: 'dir/file.txt',
    mime_type: 'text/plain',
    size: 10,
    created_at: '2024-01-01T00:00:00Z',
    updated_at: '2024-01-02T00:00:00Z',
    etag: 'etag1',
    metadata: {},
    ...overrides,
});

const source_document_fixture = (item_value: source_item, overrides: Partial<source_document> = {}): source_document => ({
    item: item_value,
    text: 'extracted text',
    data: new Uint8Array([1, 2, 3]),
    analysis: null,
    metadata: {},
    ...overrides,
});

class stub_adapter implements source_adapter {
    readonly id = 'stub';
    readonly display_name = 'Stub';
    readonly capabilities = ['list', 'fetch'] as const;
    items: source_item[] = [];
    documents = new Map<string, source_document>();
    connected_with: unknown;
    async connect(credentials?: Record<string, string | undefined>) { this.connected_with = credentials; }
    async disconnect() {}
    async list(_query: source_query = {}, _context: source_context = {}): Promise<source_page> {
        return { items: this.items, next_cursor: null, total: this.items.length, metadata: {} };
    }
    async fetch(item_id: string): Promise<source_document> {
        const found = this.documents.get(item_id);
        if (!found) throw new Error(`no doc ${item_id}`);
        return found;
    }
}

class test_connector extends adapter_connector {
    readonly id = 'testconn';
    readonly name = 'Test';
    readonly source_type = 'test_source';
    async mapToHydrograph(): Promise<HydrographImportPlan> { return empty_plan(this.id, item()); }
}

test('adapter_connector maps source kinds to ref kinds and derives parent and checksum', async () => {
    const adapter = new stub_adapter();
    const connector = new test_connector(adapter);
    adapter.items = [
        source_item_fixture({ id: 'a', kind: 'directory', path: 'dir' }),
        source_item_fixture({ id: 'b', kind: 'page', path: null, uri: 'https://x/p' }),
        source_item_fixture({ id: 'c', kind: 'feed_entry', path: 'feed/entry' }),
    ];
    const refs = await connector.listSources();
    const kinds = refs.map((ref) => ref.kind);
    assert.deepEqual(kinds, ['folder', 'page', 'page']);
    assert.equal(refs[0].parent_external_id, null);
    assert.equal(refs[2].parent_external_id, 'feed');
    assert.equal(refs[0].checksum, 'etag1');
    assert.equal(refs[0].updated_at, Date.parse('2024-01-02T00:00:00Z'));
});

test('adapter_connector document prefers analysis sha256 then etag then fallback', async () => {
    const adapter = new stub_adapter();
    const connector = new test_connector(adapter);
    const si = source_item_fixture({ id: 'doc-x', etag: null, updated_at: null });
    adapter.documents.set('doc-x', source_document_fixture(si, {
        analysis: { sha256: 'analysis-hash' } as source_document['analysis'],
    }));
    await connector.connect();
    const doc = await connector.fetchSource({
        source_type: 'test_source', external_id: 'doc-x', kind: 'file', title: 't', url: null,
        parent_external_id: null, version: null, checksum: null, updated_at: null, metadata: {},
    });
    const typed = doc as SourceDocument;
    assert.equal(typed.checksum, 'analysis-hash');
    assert.ok(typed.id.includes('analysis-hash'));
    assert.deepEqual(typed.permissions, public_permission());
});

test('adapter_connector sync emits created, unchanged, updated, and deleted events', async () => {
    const adapter = new stub_adapter();
    const connector = new test_connector(adapter);
    adapter.items = [source_item_fixture({ id: 'keep' }), source_item_fixture({ id: 'chg', etag: 'new-etag' })];
    adapter.documents.set('keep', source_document_fixture(source_item_fixture({ id: 'keep' })));
    adapter.documents.set('chg', source_document_fixture(source_item_fixture({ id: 'chg', etag: 'new-etag' })));
    await connector.connect();

    const cursor = {
        version: 1,
        items: {
            keep: { checksum: 'etag1', version: 'etag1', node_ids: [], deleted: false },
            chg: { checksum: 'old-etag', version: 'old-etag', node_ids: [], deleted: false },
            gone: { checksum: 'gone-etag', version: 'gone-etag', node_ids: [], deleted: false },
        },
    };
    const events = [];
    for await (const event of connector.sync({ mode: 'incremental', cursor: cursor as never })) events.push(event);
    const by_id = new Map(events.map((event) => [event.external_id, event.event]));
    assert.equal(by_id.get('keep'), 'unchanged');
    assert.equal(by_id.get('chg'), 'updated');
    assert.equal(by_id.get('gone'), 'deleted');

    const full = [];
    for await (const event of connector.sync({ mode: 'full', cursor: null })) full.push(event);
    assert.equal(full.some((event) => event.event === 'deleted'), false);
});

test('adapter_connector testConnection reflects adapter health', async () => {
    const adapter = new stub_adapter();
    const connector = new test_connector(adapter);
    assert.equal(await connector.testConnection(), true);
    adapter.list = async () => { throw new Error('down'); };
    assert.equal(await connector.testConnection(), false);
});

test('connector_definitions merges both catalogs with unique ids and built-ins winning', async () => {
    const { connector_definitions } = await import('./registry.js');
    const { configurable_connector_definitions } = await import('./service_catalog.js');
    const ids = connector_definitions.map((definition) => definition.id);
    assert.equal(new Set(ids).size, ids.length, 'connector_definitions must not contain duplicate ids');
    for (const definition of configurable_connector_definitions) {
        const merged = connector_definitions.find((item) => item.id === definition.id);
        assert.ok(merged, `configurable connector ${definition.id} missing from merged catalog`);
        assert.equal(merged.status, definition.status);
    }
    const generic = connector_definitions.find((definition) => definition.id === 'generic_api');
    assert.equal(generic?.status, 'configurable');
});
