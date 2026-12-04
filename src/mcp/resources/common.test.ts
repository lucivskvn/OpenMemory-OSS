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
*  file  : src/mcp/resources/common.test.ts
*  usage  : verifies resource reply shaping, URI variables, and audit wrapping
*/

import assert from 'node:assert/strict';
import test from 'node:test';
import { mcp_audit_log } from '../security/audit.js';
import { mcp_permission_error } from '../security/permissions.js';
import type { mcp_runtime } from '../runtime.js';
import { store_error } from '../../stores/errors.js';
import { json_resource, missing_project_resource, run_audited_resource, variable } from './common.js';

const content_text = (result: { contents: Array<unknown> }): unknown =>
    JSON.parse((result.contents[0] as { text: string }).text);

const runtime = () => ({
    access: { user_id: 'alice', project_id: 'proj-a' },
    audit: new mcp_audit_log(),
    requested_space: 'team:core',
    space_id: 'personal',
}) as unknown as mcp_runtime;

test('json_resource serializes the value as a JSON text content block', () => {
    const result = json_resource('longmemory://x', { ok: true });
    assert.equal(result.contents.length, 1);
    assert.equal(result.contents[0].uri, 'longmemory://x');
    assert.equal(result.contents[0].mimeType, 'application/json');
    assert.deepEqual(content_text(result), { ok: true });
});

test('missing_project_resource marks the project missing with space tags', () => {
    const result = missing_project_resource('longmemory://p', 'proj-x', { id: 'personal', label: 'Personal' }, { items: [] });
    const value = content_text(result) as Record<string, unknown>;
    assert.equal(value.project_id, 'proj-x');
    assert.equal(value.project_missing, true);
    assert.equal(value.space, 'personal');
    assert.equal(value.space_label, 'Personal');
    assert.deepEqual(value.items, []);
});

test('variable unwraps single and array template values', () => {
    assert.equal(variable({ a: 'x' }, 'a'), 'x');
    assert.equal(variable({ a: ['x', 'y'] }, 'a'), 'x');
    assert.equal(variable({}, 'a'), '');
    assert.equal(variable({ a: [] }, 'a'), '');
});

test('run_audited_resource records allowed reads with the URI project_id', async () => {
    const rt = runtime();
    const result = await run_audited_resource(rt, 'longmemory-project-decisions', { project_id: 'proj-b' }, async () =>
        json_resource('longmemory://project/proj-b/decisions', { decisions: [] }));
    assert.equal(result.contents.length, 1);
    const entry = rt.audit.entries().at(-1);
    assert.equal(entry?.tool, 'resource:longmemory-project-decisions');
    assert.equal(entry?.project_id, 'proj-b');
    assert.equal(entry?.space, 'team:core');
    assert.equal(entry?.outcome, 'allowed');
});

test('run_audited_resource falls back to the access project and classifies failures', async () => {
    const rt = runtime();
    await run_audited_resource(rt, 'longmemory-projects', {}, async () => json_resource('u', {}));
    assert.equal(rt.audit.entries().at(-1)?.project_id, 'proj-a');

    await assert.rejects(
        run_audited_resource(rt, 'longmemory-entity', {}, async () => { throw new mcp_permission_error('denied'); }),
        mcp_permission_error,
    );
    assert.equal(rt.audit.entries().at(-1)?.outcome, 'denied');

    await assert.rejects(
        run_audited_resource(rt, 'longmemory-entity', {}, async () => { throw new store_error('test_op', 'readonly database'); }),
        store_error,
    );
    const last = rt.audit.entries().at(-1);
    assert.equal(last?.outcome, 'error', 'store_error must never be classified as denied');
});
