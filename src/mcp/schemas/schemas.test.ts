/*
*      __                      __  ___
*     / /   ____  ____  ____ _/  |/  /__  ____ ___  ____  _______  __
*    / /   / __ `/ __ `/ __ `/ /|_/ / _ / __ `__ / __ / ___/ / / /
*   / /___/ /_/ / / / / /_/ / /  / /  __/ / / / / / /_/ / /  / /_/ /
*  /_____/\____/_/ /_/\__, /_/  /_/\___/_/ /_/ /_/ /____/_/   \__, /
*                      /____/                                 /____/
*
*  cavira oss (c) 2026  -  nullure (c) 2026
*  ----------------------------------------------------------
*  file  : src/mcp/schemas/schemas.test.ts
*  usage  : verifies MCP tool/resource input schema contracts
*/

import assert from 'node:assert/strict';
import test from 'node:test';
import * as z from 'zod/v4';
import {
    asset_catalog_schema,
    code_graph_schema,
    ingest_schema,
    manage_asset_schema,
    manage_skill_schema,
    project_context_schema,
    recall_schema,
    remember_decision_schema,
    report_conflicts_schema,
    sync_connector_schema,
    update_task_state_schema,
} from './tool_schemas.js';
import {
    entity_resource_schema,
    memory_resource_schema,
    project_resource_schema,
    world_resource_schema,
} from './resource_schemas.js';

const tool = (shape: Record<string, z.ZodType>) => z.object(shape);

test('recall_schema accepts the documented modes and rejects unknown ones', () => {
    const schema = tool(recall_schema);
    for (const mode of ['strict', 'historical', 'associative', 'world_grounded']) {
        assert.equal(schema.safeParse({ query: 'q', mode }).success, true);
    }
    assert.equal(schema.safeParse({ query: 'q', mode: 'fuzzy' }).success, false);
    assert.equal(schema.safeParse({ query: '' }).success, false);
});

test('token_budget is bounded between 64 and 32768 across schemas', () => {
    const schema = tool(project_context_schema);
    assert.equal(schema.safeParse({ task: 't', mode: 'coding', token_budget: 32 }).success, false);
    assert.equal(schema.safeParse({ task: 't', mode: 'coding', token_budget: 32_769 }).success, false);
    assert.equal(schema.safeParse({ task: 't', mode: 'coding', token_budget: 4096 }).success, true);
});

test('write schemas require their mandatory identifiers', () => {
    assert.equal(tool(remember_decision_schema).safeParse({ project_id: 'p', decision: 'd' }).success, false);
    assert.equal(tool(remember_decision_schema).safeParse({ project_id: 'p', decision: 'd', reason: 'r' }).success, true);
    assert.equal(tool(update_task_state_schema).safeParse({ project_id: 'p', task: 't' }).success, false);
    assert.equal(tool(report_conflicts_schema).safeParse({ project_id: 'p', severity: 'fatal' }).success, false);
    assert.equal(tool(sync_connector_schema).safeParse({ connector_id: 'github' }).success, true);
});

test('sync_connector_schema defaults dry_run to true', () => {
    const parsed = tool(sync_connector_schema).parse({ connector_id: 'github' });
    assert.equal(parsed.dry_run, true);
});

test('ingest_schema requires text and source', () => {
    const schema = tool(ingest_schema);
    assert.equal(schema.safeParse({ text: 'hello' }).success, false);
    assert.equal(schema.safeParse({ text: 'hello', source: 'cli' }).success, true);
});

test('manage_skill_schema validates action enum and visibility', () => {
    const schema = tool(manage_skill_schema);
    assert.equal(schema.safeParse({ action: 'bind', project_id: 'p' }).success, true);
    assert.equal(schema.safeParse({ action: 'delete', project_id: 'p' }).success, false);
    assert.equal(schema.safeParse({ action: 'create', project_id: 'p', visibility: 'global' }).success, false);
});

test('manage_asset_schema validates acl entries and asset bindings', () => {
    const schema = tool(manage_asset_schema);
    const base = { action: 'register' as const, project_id: 'p', type: 'skill' as const };
    assert.equal(schema.safeParse({ ...base, acl: [{ subject_type: 'user', subject_id: 'u', permissions: ['read'], effect: 'allow' }] }).success, true);
    assert.equal(schema.safeParse({ ...base, acl: [{ subject_type: 'alien', subject_id: 'u', permissions: ['read'], effect: 'allow' }] }).success, false);
    assert.equal(schema.safeParse({ ...base, bindings: [{ target_type: 'agent', target_id: 'a', injection_mode: 'direct', priority: 0.5 }] }).success, true);
    assert.equal(schema.safeParse({ ...base, bindings: [{ target_type: 'agent', target_id: 'a', injection_mode: 'direct', priority: 1.5 }] }).success, false);
});

test('code_graph_schema and asset_catalog_schema accept their action enums', () => {
    assert.equal(tool(code_graph_schema).safeParse({ action: 'impact' }).success, true);
    assert.equal(tool(code_graph_schema).safeParse({ action: 'diff' }).success, false);
    assert.equal(tool(asset_catalog_schema).safeParse({ action: 'loadout' }).success, true);
    assert.equal(tool(asset_catalog_schema).safeParse({ action: 'delete' }).success, false);
});

test('resource schemas require a non-empty identifier', () => {
    for (const schema of [project_resource_schema, entity_resource_schema, world_resource_schema, memory_resource_schema]) {
        assert.equal(schema.safeParse({}).success, false);
    }
    assert.equal(project_resource_schema.parse({ project_id: ' p ' }).project_id, 'p');
    assert.equal(memory_resource_schema.safeParse({ node_id: '' }).success, false);
});
