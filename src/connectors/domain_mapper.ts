/*
*      __                      __  ___
*     / /   ____  ____  ____ _/  |/  /__  ____ ___  ____  _______  __
*    / /   / __ \/ __ \/ __ `/ /|_/ / _ \/ __ `__ \/ __ \/ ___/ / / /
*   / /___/ /_/ / / / / /_/ / /  / /  __/ / / / / / /_/ / /  / /_/ /
*  /_____/\____/_/ /_/\__, /_/  /_/\___/_/ /_/ /_/\____/_/   \__, /
                     /____/                                 /____/
 *
 *  cavira oss (c) 2026  -  nullure (c) 2026
 *  ----------------------------------------------------------
 *  file  : src/connectors/domain_mapper.ts
 *  usage : implements the LongMemory domain mapper component
 */


import type { SourceDocument } from '../core/connector_contracts/source_document.js';
import type { connector_map_context, ConnectorSyncItem, HydrographImportPlan } from '../core/connector_contracts/source_event.js';
import { add_update_actions, deletion_plan, edge, empty_plan, finalize_plan_refs, hash, node, world } from './plan_helpers.js';

type json_record = Record<string, unknown>;

const object = (value: unknown): json_record => value && typeof value === 'object' && !Array.isArray(value) ? value as json_record : {};
const array = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
// Digs a path out of untyped connector payloads; dotted string segments and numeric
// array indexes are both accepted.
const at = (value: unknown, ...path: (string | number)[]): unknown => {
    const keys = path.flatMap((segment): (string | number)[] => typeof segment === 'string' ? segment.split('.') : [segment]);
    return keys.reduce<unknown>((current, key) => (
        current !== null && typeof current === 'object'
            ? (current as Record<PropertyKey, unknown>)[key]
            : undefined
    ), value);
};
const string = (value: unknown, fallback = '') => value === null || value === undefined ? fallback : String(value);

function finish(plan: HydrographImportPlan, item: ConnectorSyncItem, context: connector_map_context, root_key: string, document: SourceDocument): HydrographImportPlan {
    plan.entities_to_resolve.push(...plan.nodes_to_create.flatMap((planned) => planned.entities));
    finalize_plan_refs(plan);
    if (item.event === 'updated' || item.event === 'permission_changed' || item.event === 'moved' || item.event === 'renamed') {
        add_update_actions(plan, context, root_key, document.external_id, item.recorded_at);
    }
    return plan;
}

export async function map_issue_tracker_to_hydrograph(connector_id: string, item: ConnectorSyncItem, context: connector_map_context): Promise<HydrographImportPlan> {
    if (item.event === 'deleted') return deletion_plan(connector_id, item, context);
    const document = item.document;
    if (!document) throw new Error(`${connector_id} issue item has no document`);
    const payload = object(document.metadata.payload ?? document.metadata);
    const project = string(at(payload, 'project.name') ?? payload.project_name ?? at(payload, 'team.name') ?? at(payload, 'workspace.name'), connector_id);
    const project_key = `project:${project}`;
    const issue_key = `issue:${document.external_id}`;
    const plan = empty_plan(connector_id, item);
    plan.worlds_to_create.push(world(project_key, project, document.created_at ?? item.recorded_at, null, { connector_id, project, issue_tracker: true }, document.permissions));
    const author = string(at(payload, 'creator.displayName') ?? at(payload, 'creator.name') ?? at(payload, 'author.name') ?? document.author);
    const assignee = string(at(payload, 'assignee.displayName') ?? at(payload, 'assignee.name') ?? payload.assignee);
    plan.nodes_to_create.push(node(connector_id, document, issue_key, project_key, document.content || `${document.title}\n${string(at(payload, 'description'))}`, {
        checksum: document.checksum,
        title: document.title,
        facet: 'semantic',
        entities: [
            { name: project, type: 'project', observed_at: document.updated_at ?? document.fetched_at, metadata: { role: 'issue_project' } },
            ...(author ? [{ name: author, type: 'person' as const, observed_at: document.updated_at ?? document.fetched_at, metadata: { role: 'issue_author' } }] : []),
            ...(assignee ? [{ name: assignee, type: 'person' as const, observed_at: document.updated_at ?? document.fetched_at, metadata: { role: 'issue_assignee' } }] : []),
        ],
        metadata: { issue: true, project, status: at(payload, 'status.name') ?? payload.state ?? payload.status, priority: payload.priority, labels: payload.labels ?? [], citation: { url: document.url, external_id: document.external_id, version: document.version } },
    }));
    const comments_source = payload.comments;
    const comments = Array.isArray(comments_source)
        ? comments_source
        : array(at(comments_source, 'nodes') ?? at(comments_source, 'values'));
    comments.forEach((comment, index) => {
        const c = object(comment);
        const body = string(at(c, 'body.content', 0, 'content', 0, 'text') ?? c.body ?? c.text);
        if (!body) return;
        const comment_id = c.id ?? index;
        const key = `comment:${string(comment_id, String(index))}`;
        const comment_document = { ...document, external_id: `${document.external_id}:comment:${string(comment_id, String(index))}`, title: `Comment on ${document.title}`, content: body, checksum: hash(body), version: string(at(c, 'updated_at') ?? at(c, 'updated') ?? c.id, String(index)), author: string(at(c, 'author.displayName') ?? at(c, 'author.name') ?? at(c, 'user.name')), created_at: Date.parse(string(at(c, 'created_at') ?? at(c, 'created'))) || document.created_at, updated_at: Date.parse(string(at(c, 'updated_at') ?? at(c, 'updated'))) || document.updated_at };
        plan.nodes_to_create.push(node(connector_id, comment_document, key, project_key, body, { facet: 'semantic', entities: comment_document.author ? [{ name: comment_document.author, type: 'person', observed_at: comment_document.updated_at ?? document.fetched_at }] : [], metadata: { issue_comment: true, issue_external_id: document.external_id } }));
        plan.edges_to_create.push(edge(`contains:${key}`, issue_key, key, 'contains', item.recorded_at));
    });
    const transitions = array(at(payload, 'changelog.histories') ?? payload.transitions ?? payload.history);
    transitions.forEach((transition, index) => {
        const t = object(transition);
        const text = string(t.summary ?? t.toString ?? `${string(t.from)} -> ${string(t.to)}`).trim();
        if (!text) return;
        const key = `transition:${string(t.id ?? index)}`;
        plan.nodes_to_create.push(node(connector_id, { ...document, external_id: `${document.external_id}:transition:${string(t.id ?? index)}`, checksum: hash(text), version: string(t.id, String(index)) }, key, project_key, text, { facet: 'reflective', metadata: { status_transition: true, issue_external_id: document.external_id } }));
        plan.edges_to_create.push(edge(`derived:${key}`, key, issue_key, 'derived_from', item.recorded_at));
    });
    return finish(plan, item, context, issue_key, document);
}

export async function map_chat_to_hydrograph(connector_id: string, item: ConnectorSyncItem, context: connector_map_context): Promise<HydrographImportPlan> {
    if (item.event === 'deleted') return deletion_plan(connector_id, item, context);
    const document = item.document;
    if (!document) throw new Error(`${connector_id} message item has no document`);
    const payload = object(document.metadata.payload ?? document.metadata);
    const workspace = string(payload.workspace_name ?? payload.guild_name ?? at(payload, 'team.name'), connector_id);
    const channel = string(payload.channel_name ?? at(payload, 'channel.name'), 'messages');
    const workspace_key = `workspace:${workspace}`;
    const channel_key = `channel:${channel}`;
    const message_key = `message:${document.external_id}`;
    const plan = empty_plan(connector_id, item);
    plan.worlds_to_create.push(
        world(workspace_key, workspace, document.created_at ?? item.recorded_at, null, { connector_id, workspace, communication: true }, document.permissions),
        world(channel_key, channel, document.created_at ?? item.recorded_at, workspace_key, { connector_id, workspace, channel }, document.permissions),
    );
    const author = string(at(payload, 'author.display_name') ?? at(payload, 'author.username') ?? payload.user_name ?? at(payload, 'user.name') ?? document.author);
    plan.nodes_to_create.push(node(connector_id, document, message_key, channel_key, document.content, {
        checksum: document.checksum,
        facet: 'semantic',
        entities: author ? [{ name: author, type: 'person', observed_at: document.updated_at ?? document.fetched_at, metadata: { role: 'message_author' } }] : [],
        metadata: { message: true, workspace, channel, thread_id: payload.thread_id ?? payload.thread_ts ?? null, reactions: payload.reactions ?? [], citation: { url: document.url, external_id: document.external_id } },
    }));
    const replies = array(payload.replies ?? at(payload, 'thread.messages'));
    replies.forEach((reply, index) => {
        const r = object(reply);
        const text = string(r.content ?? r.text ?? r.body);
        if (!text) return;
        const reply_id = r.id ?? r.ts ?? index;
        const key = `reply:${string(reply_id)}`;
        const reply_author = string(at(r, 'author.display_name') ?? at(r, 'author.username') ?? r.user_name ?? at(r, 'user.name'));
        plan.nodes_to_create.push(node(connector_id, { ...document, external_id: `${document.external_id}:reply:${string(reply_id)}`, checksum: hash(text), version: string(r.edited_timestamp ?? r.ts ?? r.id, String(index)), author: reply_author || null, created_at: Date.parse(string(r.timestamp ?? r.created_at)) || document.created_at, updated_at: Date.parse(string(r.edited_timestamp ?? r.updated_at)) || document.updated_at }, key, channel_key, text, { facet: 'semantic', entities: reply_author ? [{ name: reply_author, type: 'person', observed_at: document.updated_at ?? document.fetched_at }] : [], metadata: { thread_reply: true, parent_external_id: document.external_id } }));
        plan.edges_to_create.push(edge(`contains:${key}`, message_key, key, 'contains', item.recorded_at));
    });
    return finish(plan, item, context, message_key, document);
}

export async function map_email_to_hydrograph(connector_id: string, item: ConnectorSyncItem, context: connector_map_context): Promise<HydrographImportPlan> {
    if (item.event === 'deleted') return deletion_plan(connector_id, item, context);
    const document = item.document;
    if (!document) throw new Error('email item has no document');
    const payload = object(document.metadata);
    const mailbox = string(payload.mailbox, 'Inbox');
    const thread = string(payload.thread_id ?? at(payload, 'references', 0), document.external_id);
    const mailbox_key = `mailbox:${mailbox}`;
    const thread_key = `thread:${thread}`;
    const message_key = `email:${document.external_id}`;
    const participants = [document.author, ...array(payload.to), ...array(payload.cc)].filter((value): value is string => typeof value === 'string' && Boolean(value));
    const plan = empty_plan(connector_id, item);
    plan.worlds_to_create.push(
        world(mailbox_key, mailbox, document.created_at ?? item.recorded_at, null, { mailbox }, document.permissions),
        world(thread_key, document.title, document.created_at ?? item.recorded_at, mailbox_key, { thread_id: thread }, document.permissions),
    );
    plan.nodes_to_create.push(node(connector_id, document, message_key, thread_key, document.content, { checksum: document.checksum, facet: 'semantic', entities: participants.map((name) => ({ name, type: 'person', observed_at: document.updated_at ?? document.fetched_at, metadata: { role: 'email_participant' } })), metadata: { email: true, mailbox, thread_id: thread, message_id: payload.message_id, attachments: payload.attachments ?? [], citation: { external_id: document.external_id, url: document.url } } }));
    return finish(plan, item, context, message_key, document);
}

export async function map_pdf_to_hydrograph(connector_id: string, item: ConnectorSyncItem, context: connector_map_context): Promise<HydrographImportPlan> {
    if (item.event === 'deleted') return deletion_plan(connector_id, item, context);
    const document = item.document;
    if (!document) throw new Error('PDF item has no document');
    const plan = empty_plan(connector_id, item);
    const world_key = `pdf:${document.external_id}`;
    const root_key = 'pdf';
    plan.worlds_to_create.push(world(world_key, document.title, document.created_at ?? item.recorded_at, null, { pdf: true, version: document.version }, document.permissions));
    plan.nodes_to_create.push(node(connector_id, document, root_key, world_key, `PDF: ${document.title}`, { checksum: document.checksum, facet: 'semantic', metadata: { pdf_root: true, citation: { url: document.url, version: document.version } } }));
    const pages = array(document.metadata.pages);
    pages.forEach((page, index) => {
        const p = object(page);
        const content = string(at(p, 'text') ?? at(p, 'content'));
        if (!content) return;
        const number = Number(at(p, 'page') ?? at(p, 'number') ?? index + 1);
        const key = `page:${number}`;
        plan.nodes_to_create.push(node(connector_id, { ...document, external_id: `${document.external_id}:page:${number}`, checksum: hash(content), version: `${document.version}:page:${number}` }, key, world_key, content, { facet: 'semantic', metadata: { page: number, headings: p.headings ?? [], citation: { url: document.url, page: number, version: document.version } } }));
        plan.edges_to_create.push(edge(`contains:${key}`, root_key, key, 'contains', item.recorded_at, { page: number }));
    });
    return finish(plan, item, context, root_key, document);
}

export async function map_record_to_hydrograph(connector_id: string, item: ConnectorSyncItem, context: connector_map_context): Promise<HydrographImportPlan> {
    if (item.event === 'deleted') return deletion_plan(connector_id, item, context);
    const document = item.document;
    if (!document) throw new Error(`${connector_id} record has no document`);
    const collection = string(document.metadata.collection ?? document.metadata.table ?? document.metadata.type, connector_id);
    const world_key = `collection:${collection}`;
    const root_key = `record:${document.external_id}`;
    const plan = empty_plan(connector_id, item);
    plan.worlds_to_create.push(world(world_key, collection, document.created_at ?? item.recorded_at, null, { connector_id, collection, record_collection: true }, document.permissions));
    plan.nodes_to_create.push(node(connector_id, document, root_key, world_key, document.content, { checksum: document.checksum, facet: 'semantic', metadata: { record: true, collection, fields: document.metadata.payload ?? document.metadata, citation: { url: document.url, external_id: document.external_id, version: document.version } } }));
    const parent = string(document.metadata.parent_external_id);
    if (parent) {
        const parent_key = `parent:${parent}`;
        plan.nodes_to_create.push(node(connector_id, { ...document, external_id: parent, checksum: hash(parent), version: 'reference', created_at: 1, updated_at: 1, fetched_at: 1 }, parent_key, world_key, `External record: ${parent}`, { checksum: hash(parent), facet: 'semantic', metadata: { reference: true, external_id: parent } }));
        plan.edges_to_create.push(edge(`refers:${parent}`, root_key, parent_key, 'refers_to', item.recorded_at));
    }
    return finish(plan, item, context, root_key, document);
}
