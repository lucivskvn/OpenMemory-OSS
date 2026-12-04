/*
*      __                      __  ___
*     / /   ____  ____  ____ _/  |/  /__  ____ ___  ____  _______  __
*    / /   / __ \/ __ \/ __ `/ /|_/ / _ \/ __ `__ \/ __ \/ ___/ / / /
*   / /___/ /_/ / / / / /_/ / /  / /  __/ / / / / / /_/ / /  / /_/ /
*  /_____/\____/_/ /_/\__, /_/  /_/\___/_/ /_/ /_/\____/_/   \__, /
*                     /____/                                 /____/
 *
 *  cavira oss (c) 2026  -  nullure (c) 2026
 *  ----------------------------------------------------------
 *  file  : src/core/project/project_assets.test.ts
 *  usage : checks asset status transition rules and visibility grants
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import {
    asset_status_transition_allowed,
    assert_asset_status_transition,
    decide_memory_asset_access,
    type memory_asset,
} from './project_assets.js';

const asset = (overrides: Partial<memory_asset> = {}): memory_asset => ({
    asset_id: 'a1', node_id: 'n1', project_id: 'p1',
    type: 'skill', name: 'skill', description: 'desc', owner_id: 'owner',
    source_type: 'test', source_ref: null, content_ref: 'ref', version: 1,
    status: 'approved', visibility: 'project', team_ids: [], acl: [], bindings: [],
    confidence: 0.5, expires_at: null, labels: [], payload: {}, metadata: {},
    created_at: 0, updated_at: 0,
    ...overrides,
});

test('asset status transitions follow the lifecycle table', () => {
    assert.equal(asset_status_transition_allowed('draft', 'approved'), true);
    assert.equal(asset_status_transition_allowed('draft', 'deprecated'), false);
    assert.equal(asset_status_transition_allowed('approved', 'deprecated'), true);
    assert.equal(asset_status_transition_allowed('archived', 'approved'), false);
    assert.equal(asset_status_transition_allowed('failed', 'draft'), true);
    assert.doesNotThrow(() => assert_asset_status_transition('candidate', 'approved'));
    assert.throws(() => assert_asset_status_transition('archived', 'draft'), /invalid asset status transition: archived -> draft/);
});

test('decide_memory_asset_access grants project visibility for read and use', () => {
    const decision = decide_memory_asset_access(asset(), { user_id: 'someone' }, 'use');
    assert.equal(decision.allowed, true);
    assert.equal(decision.reason, 'project visibility');
    const manage = decide_memory_asset_access(asset(), { user_id: 'someone' }, 'manage');
    assert.equal(manage.allowed, false);
    assert.match(manage.reason, /requires owner or explicit ACL/);
});

test('decide_memory_asset_access resolves team, agent, and task visibility', () => {
    const team = asset({ visibility: 'team', team_ids: ['t1'] });
    assert.equal(decide_memory_asset_access(team, { team_ids: ['t1'] }, 'read').reason, 'team visibility');
    assert.equal(decide_memory_asset_access(team, { team_ids: ['t2'] }, 'read').allowed, false);

    const agent = asset({
        visibility: 'agent',
        bindings: [{ target_type: 'agent', target_id: 'ag1', injection_mode: 'reference', priority: 0.5, required: false, enabled: true, created_by: 'system' }],
    });
    assert.equal(decide_memory_asset_access(agent, { agent_id: 'ag1' }, 'use').reason, 'agent binding');
    assert.equal(decide_memory_asset_access(agent, { agent_id: 'ag2' }, 'use').allowed, false);

    const task = asset({
        visibility: 'task',
        bindings: [{ target_type: 'task', target_id: 'task1', injection_mode: 'reference', priority: 0.5, required: false, enabled: true, created_by: 'system' }],
    });
    assert.equal(decide_memory_asset_access(task, { task_id: 'task1' }, 'read').reason, 'task binding');
});

test('deny ACLs and owner short-circuit before visibility grants', () => {
    const denied = asset({
        acl: [{ subject_type: 'user', subject_id: 'u1', permissions: ['use'], effect: 'deny' }],
    });
    const decision = decide_memory_asset_access(denied, { user_id: 'u1' }, 'use');
    assert.equal(decision.allowed, false);
    assert.match(decision.reason, /denied by user:u1/);

    const owned = asset({ owner_id: 'owner' });
    assert.equal(decide_memory_asset_access(owned, { user_id: 'owner' }, 'manage').reason, 'asset owner');
});
