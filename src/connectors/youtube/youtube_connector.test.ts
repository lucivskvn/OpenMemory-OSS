/*
*      __                      __  ___
*     / /   ____  ____  ____ _/  |/  /__  ____ ___  ____  _______  __
*    / /   / __ `/ __ `/ __ `/ /|_/ / _ / __ `__ / __ / ___/ / / /
*   / /___/ /_/ / / / / /_/ / /  / /  __/ / / / / / /_/ / /  / /_/ /
*  /_____/\____/_/ /_/\__, /_/  /_/\___/_/ /_/ /_/ /____/_/   \__, /
*                     /____/                                 /____/
*
*  cavira oss (c) 2026  -  nullure (c) 2026
*  ----------------------------------------------------------
*  file  : src/connectors/youtube/youtube_connector.test.ts
*  usage : tests the YouTube connector sync lifecycle and hydrograph mapping
*/

import assert from 'node:assert/strict';
import test from 'node:test';
import type { SourceDocument } from '../../core/connector_contracts/source_document.js';
import { public_permission } from '../../core/connector_contracts/permission.js';
import type { ConnectorSyncItem, connector_map_context } from '../../core/connector_contracts/source_event.js';
import { youtube_connector } from './youtube_connector.js';
import { map_youtube_to_hydrograph } from './youtube_mapper.js';

const video_document = (overrides: Partial<SourceDocument> = {}): SourceDocument => ({
    id: 'v1',
    source_type: 'youtube',
    external_id: 'vid-1',
    url: 'https://youtube.com/watch?v=vid-1',
    title: 'Keynote',
    author: 'channel-one',
    created_at: 100,
    updated_at: 200,
    fetched_at: 300,
    content: 'transcript text',
    metadata: {
        channel: 'Channel One',
        duration_seconds: 600,
        topics: ['engineering', 'memory'],
        transcript: [
            { start_seconds: 0, duration_seconds: 5, text: 'welcome to the talk', speaker: 'Host' },
            { start_seconds: 5, duration_seconds: 4, text: 'let us discuss recall', speaker: null },
        ],
    },
    permissions: public_permission(),
    version: 'v1',
    checksum: 'sum-1',
    ...overrides,
});

const sync_item = (document: SourceDocument | null, event: ConnectorSyncItem['event'] = 'created'): ConnectorSyncItem => ({
    id: `evt-${event}`,
    source_type: 'youtube',
    external_id: document?.external_id ?? 'vid-1',
    event,
    recorded_at: 500,
    ref: {
        source_type: 'youtube', external_id: document?.external_id ?? 'vid-1', kind: 'video',
        title: document?.title ?? 'vid-1', url: document?.url ?? null, parent_external_id: null,
        version: document?.version ?? 'v1', checksum: document?.checksum ?? 'sum-1', updated_at: 200, metadata: {},
    },
    document,
    previous_checksum: null,
    metadata: {},
});

const context = (): connector_map_context => ({
    connector_id: 'youtube',
    source_type: 'youtube',
    now: 500,
    previous: null,
    default_permission: public_permission(),
});

test('youtube connector lists, fetches, and reports missing videos', async () => {
    const connector = new youtube_connector();
    await connector.connect({ videos: [video_document()] });
    const refs = await connector.listSources();
    assert.equal(refs.length, 1);
    assert.equal(refs[0].kind, 'video');
    assert.equal(refs[0].external_id, 'vid-1');
    const fetched = await connector.fetchSource(refs[0]) as SourceDocument;
    assert.equal(fetched.title, 'Keynote');
    await assert.rejects(() => connector.fetchSource({ ...refs[0], external_id: 'missing' }), /not found/);
});

test('youtube sync emits created, unchanged, updated, and deleted events', async () => {
    const connector = new youtube_connector();
    await connector.connect({ videos: [video_document()] });
    const collect = async (cursor: Parameters<youtube_connector['sync']>[0]['cursor']) => {
        const events = [];
        for await (const event of connector.sync({ mode: 'incremental', cursor })) events.push(event);
        return events;
    };
    const created = await collect(null);
    assert.equal(created[0].event, 'created');

    const cursor = {
        version: 1,
        items: Object.fromEntries(created.map((event) => [event.external_id, { checksum: event.document!.checksum, version: 'v1', node_ids: [], deleted: false }])),
    };
    assert.equal((await collect(cursor as never))[0].event, 'unchanged');

    await connector.connect({ videos: [video_document({ checksum: 'sum-2' })] });
    const updated = await collect(cursor as never);
    assert.equal(updated[0].event, 'updated');

    await connector.connect({ videos: [] });
    const deleted = await collect(cursor as never);
    assert.equal(deleted[0].event, 'deleted');
});

test('map_youtube_to_hydrograph emits a video world, root node, and timestamped segment nodes', async () => {
    const plan = await map_youtube_to_hydrograph('youtube', sync_item(video_document()), context());
    assert.equal(plan.worlds_to_create.length, 1);
    assert.equal(plan.worlds_to_create[0].key, 'video:vid-1');
    // root video node + two transcript segments
    assert.equal(plan.nodes_to_create.length, 3);
    const segments = plan.nodes_to_create.filter((planned) => planned.checksum !== undefined && planned.metadata?.start_seconds !== undefined);
    assert.equal(segments.length, 2);
    const first = segments[0];
    const first_meta = first.metadata as { start_seconds?: number; citation?: { url?: string | null } };
    assert.equal(first_meta.start_seconds, 0);
    assert.ok(String(first_meta.citation?.url ?? '').includes('t=0s'));
    assert.equal(plan.edges_to_create.filter((edge) => edge.type === 'contains').length, 2);
    const entity_names = plan.entities_to_resolve.map((entity) => entity.name);
    assert.ok(entity_names.includes('Channel One'));
    assert.ok(entity_names.includes('Host'));
    assert.ok(entity_names.includes('engineering'));
});

test('map_youtube_to_hydrograph plans deletion and rejects missing documents', async () => {
    const deleted = await map_youtube_to_hydrograph('youtube', sync_item(null, 'deleted'), context());
    assert.ok(deleted.deletion_or_supersession_actions.length > 0 || deleted.nodes_to_create.length === 0);
    await assert.rejects(() => map_youtube_to_hydrograph('youtube', sync_item(null, 'created'), context()), /no document/);
});
