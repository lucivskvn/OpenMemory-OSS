/*
*      __                      __  ___
*     / /   ____  ____  ____ _/  |/  /__  ____ ___  ____  _______  __
*    / /   / __ `/ __ `/ __ `/ /|_/ / _ / __ `__ / __ / ___/ / / /
*   / /___/ /_/ / / / / /_/ / / /  / /  __/ / / / / / /_/ / /  / /_/ /
*  /_____/\____/_/ /_/\__, /_/  /_/\___/_/ /_/ /_/ /____/_/   \__, /
*                      /____/                                 /____/
*
*  cavira oss (c) 2026  -  nullure (c) 2026
*  ----------------------------------------------------------
*  file  : src/mcp/tools/common.test.ts
*  usage  : verifies audited tool plumbing and result shaping
*/

import assert from 'node:assert/strict';
import test from 'node:test';
import { mcp_audit_log } from '../security/audit.js';
import { mcp_permission_error } from '../security/permissions.js';
import { mcp_tool_names } from '../security/tool_allowlist.js';
import type { mcp_runtime } from '../runtime.js';
import { store_error } from '../../stores/errors.js';
import { includes_vectors, json_tool_result, run_audited_tool } from './common.js';

const content_text = (result: { content: Array<unknown> }): unknown =>
    JSON.parse((result.content[0] as { text: string }).text);

const runtime = (overrides: Record<string, unknown> = {}) => ({
    access: {
        user_id: 'alice',
        project_id: 'proj-a',
        team_ids: [],
        roles: [],
        agent_id: null,
        framework: null,
        read_only: false,
        allowed_tools: new Set(mcp_tool_names),
    },
    audit: new mcp_audit_log(),
    requested_space: null,
    space_id: 'personal',
    ...overrides,
}) as unknown as mcp_runtime;

test('json_tool_result emits a single text content block without structuredContent', () => {
    const result = json_tool_result({ a: 1 }, false);
    assert.equal(result.content.length, 1);
    assert.equal(result.content[0].type, 'text');
    assert.deepEqual(content_text(result), { a: 1 });
    assert.equal('structuredContent' in result, false);
});

test('json_tool_result strips vectors unless include_vectors is set', () => {
    const value = { node: { id: 'n1', vectors: { semantic: [0.1] } } };
    const stripped = content_text(json_tool_result(value, false)) as { node: { vectors?: unknown } };
    assert.equal(stripped.node.vectors, undefined);
    const kept = content_text(json_tool_result(value, true)) as { node: { vectors: { semantic: number[] } } };
    assert.deepEqual(kept.node.vectors.semantic, [0.1]);
});

test('includes_vectors honors the input flag before the env default', () => {
    assert.equal(includes_vectors({ include_vectors: true }), true);
    assert.equal(includes_vectors({ include_vectors: false }), false);
});

test('run_audited_tool records an allowed outcome with resolved project', async () => {
    const rt = runtime();
    const result = await run_audited_tool(rt, 'longmemory_recall', { project_id: 'proj-a' }, async (audit) => {
        audit.project('proj-a');
        return { hits: [] };
    });
    assert.deepEqual(content_text(result), { hits: [] });
    const entry = rt.audit.entries().at(-1);
    assert.equal(entry?.tool, 'longmemory_recall');
    assert.equal(entry?.outcome, 'allowed');
    assert.equal(entry?.project_id, 'proj-a');
    assert.equal(entry?.user_id, 'alice');
});

test('run_audited_tool records denials for disallowed tools and permission errors', async () => {
    const rt = runtime({
        access: {
            user_id: 'alice', project_id: null, team_ids: [], roles: [], agent_id: null,
            framework: null, read_only: false, allowed_tools: new Set(['longmemory_recall']),
        },
    });
    await assert.rejects(
        run_audited_tool(rt, 'longmemory_ingest', {}, async () => 'never'),
        mcp_permission_error,
    );
    assert.equal(rt.audit.entries().at(-1)?.outcome, 'denied');

    const rt2 = runtime();
    await assert.rejects(
        run_audited_tool(rt2, 'longmemory_recall', {}, async () => { throw new mcp_permission_error('nope'); }),
        mcp_permission_error,
    );
    assert.equal(rt2.audit.entries().at(-1)?.outcome, 'denied');
});

test('run_audited_tool records errors, and store_error is never classified as denied', async () => {
    const rt = runtime();
    await assert.rejects(
        run_audited_tool(rt, 'longmemory_recall', {}, async () => { throw new Error('disk on fire'); }),
        /disk on fire/,
    );
    const entry = rt.audit.entries().at(-1);
    assert.equal(entry?.outcome, 'error');
    assert.equal(entry?.error, 'disk on fire');

    const rt2 = runtime();
    await assert.rejects(
        run_audited_tool(rt2, 'longmemory_recall', {}, async () => {
            throw new store_error('test_op', 'SQLITE_READONLY: permission denied wording inside a store failure');
        }),
        store_error,
    );
    assert.equal(rt2.audit.entries().at(-1)?.outcome, 'error');
});
