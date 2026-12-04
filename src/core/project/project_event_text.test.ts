/*
*      __                      __  ___
*     / /   ____  ____  ____ _/  |/  /__  ____ ___  ____  _______  __
*    / /   / __ `/ __ `/ __ `/ /|_/ / _ / __ `__ / __ / ___/ / / /
*   / /___/ /_/ / / / / /_/ / /  / /  __/ / / / / / /_/ / /  / /_/ /
*  /_____/\____/_/ /_/\__, /_/  /_/\___/_/ /_/ /_//____/_/   \__, /
*                      /____/                                 /____/
*
*  cavira oss (c) 2026  -  nullure (c) 2026
*  ----------------------------------------------------------
*  file  : src/core/project/project_event_text.test.ts
*  usage  : verifies event text assembly for skills and assets
*/

import assert from 'node:assert/strict';
import test from 'node:test';
import { asset_event_text, skill_event_text } from './project_event_text.js';

test('skill_event_text trims fields, dedupes and numbers instructions', () => {
    const text = skill_event_text('  deploy ', ' Ship it ', [' step one ', '', 'step one', 'step two']);
    assert.equal(text, 'deploy\n\nShip it\n\n1. step one\n2. step two');
});

test('skill_event_text handles empty instruction lists', () => {
    assert.equal(skill_event_text('name', 'desc', []), 'name\n\ndesc\n\n');
});

test('asset_event_text formats type, name, and description', () => {
    assert.equal(asset_event_text('skill', ' runbook ', ' how to ship '), 'skill: runbook\n\nhow to ship');
});
