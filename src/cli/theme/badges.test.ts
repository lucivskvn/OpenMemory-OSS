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
*  file  : src/cli/theme/badges.test.ts
*  usage  : verifies badge rendering modes and status mapping
*/

import assert from 'node:assert/strict';
import test from 'node:test';
import { create_colors, strip_ansi } from './colors.js';
import { badge, badge_names, status_badge } from './badges.js';

const plain = create_colors(false);
const colored = create_colors(true);

test('badge returns the bare name without human styling', () => {
    for (const name of badge_names) assert.equal(badge(name, false, plain), name);
});

test('badge wraps the name in brackets and paints it when human', () => {
    assert.equal(badge('ACTIVE', true, plain), '[ACTIVE]');
    const painted = badge('FAILED', true, colored);
    assert.notEqual(strip_ansi(painted), painted);
    assert.match(strip_ansi(painted), /^\[FAILED\]$/);
});

test('status_badge maps lifecycle statuses to badge names', () => {
    assert.equal(status_badge('completed'), 'DONE');
    assert.equal(status_badge('pass'), 'DONE');
    assert.equal(status_badge('blocked'), 'BLOCKED');
    assert.equal(status_badge('error'), 'FAILED');
    assert.equal(status_badge('STALE'), 'STALE');
    assert.equal(status_badge('superseded'), 'SUPERSEDED');
    assert.equal(status_badge('contradicted'), 'CONTRADICTED');
    assert.equal(status_badge('active'), 'ACTIVE');
    assert.equal(status_badge('pending'), 'OPEN');
    assert.equal(status_badge(''), 'OPEN');
});
