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
*  file  : src/mcp/security/permissions.test.ts
*  usage  : verifies MCP access resolvers and read assertions
*/

import assert from 'node:assert/strict';
import test from 'node:test';
import type { HydroNode } from '../../core/types/hydro_node.js';
import type { World } from '../../core/types/world.js';
import { control_error } from '../../control/errors.js';
import {
    assert_node_readable,
    assert_tool_allowed,
    assert_world_readable,
    assert_write_allowed,
    mcp_permission_error,
    recall_permission,
    resolve_agent,
    resolve_framework,
    resolve_project,
    resolve_user,
    type mcp_access,
} from './permissions.js';
import { mcp_tool_names } from './tool_allowlist.js';

const access = (overrides: Partial<mcp_access> = {}): mcp_access => ({
    user_id: 'alice',
    project_id: 'proj-a',
    team_ids: ['core'],
    roles: ['admin'],
    agent_id: 'agent-1',
    framework: 'claude',
    read_only: false,
    allowed_tools: new Set(mcp_tool_names),
    ...overrides,
});

test('resolve_agent returns the pinned agent and rejects a different request', () => {
    assert.equal(resolve_agent(access()), 'agent-1');
    assert.equal(resolve_agent(access(), 'agent-1'), 'agent-1');
    assert.throws(() => resolve_agent(access(), 'agent-2'), mcp_permission_error);
    assert.equal(resolve_agent(access({ agent_id: null }), 'agent-9'), 'agent-9');
});

test('resolve_framework matches case-insensitively and rejects mismatches', () => {
    assert.equal(resolve_framework(access(), 'Claude'), 'Claude');
    assert.throws(() => resolve_framework(access(), 'cursor'), /permission denied for framework/);
    assert.equal(resolve_framework(access({ framework: null }), 'cursor'), 'cursor');
});

test('assert_tool_allowed and assert_write_allowed enforce the allowlist and read-only flag', () => {
    const restricted = access({ allowed_tools: new Set(['longmemory_recall']) });
    assert.doesNotThrow(() => assert_tool_allowed(restricted, 'longmemory_recall'));
    assert.throws(() => assert_tool_allowed(restricted, 'longmemory_ingest'), mcp_permission_error);
    assert.throws(() => assert_write_allowed(access({ read_only: true }), 'longmemory_ingest'), /read-only/);
    assert.doesNotThrow(() => assert_write_allowed(access(), 'longmemory_ingest'));
});

test('resolve_user rejects a different user_id with identity_mismatch', () => {
    assert.equal(resolve_user(access(), 'alice'), 'alice');
    assert.equal(resolve_user(access(), undefined), 'alice');
    assert.throws(() => resolve_user(access(), 'bob'), (error: unknown) => error instanceof control_error && error.code === 'identity_mismatch');
});

test('resolve_project pins the configured project and rejects others', () => {
    assert.equal(resolve_project(access()), 'proj-a');
    assert.equal(resolve_project(access(), 'proj-a'), 'proj-a');
    assert.throws(() => resolve_project(access(), 'proj-b'), /permission denied for project/);
    assert.equal(resolve_project(access({ project_id: null }), 'proj-b'), 'proj-b');
    assert.equal(resolve_project(access({ project_id: null })), null);
});

test('recall_permission scopes user and project into the gate context', () => {
    const permission = recall_permission(access());
    assert.deepEqual(permission, { user_id: 'alice', project_ids: ['proj-a'], allow_private: false });
    assert.deepEqual(recall_permission(access({ project_id: null }), undefined, 'proj-b').project_ids, ['proj-b']);
});

const node = (overrides: { project_id?: string | null; permission?: HydroNode['contract']['source_permission'] } = {}): HydroNode => ({
    id: 'node-1',
    metadata: overrides.project_id === undefined ? {} : { project_id: overrides.project_id },
    contract: { source_permission: overrides.permission ?? null },
}) as unknown as HydroNode;

const world = (project_id: string | null): World => ({
    id: 'world-1',
    metadata: project_id === null ? {} : { project_id },
}) as unknown as World;

test('assert_node_readable enforces the project pin before source permissions', () => {
    // A project-pinned access only reads nodes stamped with that project id.
    assert.throws(() => assert_node_readable(access(), node()), /permission denied for memory/);
    assert.doesNotThrow(() => assert_node_readable(access({ project_id: null }), node()));
    assert.doesNotThrow(() => assert_node_readable(access(), node({ project_id: 'proj-a' })));
    assert.throws(() => assert_node_readable(access(), node({ project_id: 'proj-b' })), /permission denied for memory/);
});

test('assert_node_readable allows public and missing permissions', () => {
    const open = access({ project_id: null });
    assert.doesNotThrow(() => assert_node_readable(open, node()));
    assert.doesNotThrow(() => assert_node_readable(open, node({
        permission: { scope: 'public', user_ids: [], team_ids: [], project_ids: [], source_id: null },
    })));
});

test('assert_node_readable enforces source permission scopes', () => {
    const private_node = node({
        permission: { scope: 'private', user_ids: ['bob'], team_ids: [], project_ids: [], source_id: null },
    });
    assert.throws(() => assert_node_readable(access({ project_id: null }), private_node), /permission denied for memory/);
    const own_node = node({
        permission: { scope: 'user_only', user_ids: ['alice'], team_ids: [], project_ids: [], source_id: null },
    });
    assert.doesNotThrow(() => assert_node_readable(access({ project_id: null }), own_node));
    const project_node = node({
        project_id: 'proj-a',
        permission: { scope: 'project', user_ids: [], team_ids: [], project_ids: ['proj-a'], source_id: null },
    });
    assert.doesNotThrow(() => assert_node_readable(access(), project_node));
    const other_project_node = node({
        project_id: 'proj-a',
        permission: { scope: 'project', user_ids: [], team_ids: [], project_ids: ['proj-b'], source_id: null },
    });
    assert.throws(() => assert_node_readable(access(), other_project_node), /permission denied for memory/);
});

test('assert_world_readable enforces project pinning only', () => {
    assert.doesNotThrow(() => assert_world_readable(access(), world('proj-a')));
    assert.doesNotThrow(() => assert_world_readable(access({ project_id: null }), world(null)));
    assert.throws(() => assert_world_readable(access(), world(null)), /permission denied for world/);
    assert.throws(() => assert_world_readable(access(), world('proj-b')), /permission denied for world/);
});
