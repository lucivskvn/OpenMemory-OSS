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
*  file  : src/cli/output/table.test.ts
*  usage  : verifies table rendering, width shrinking, and empty input
*/

import assert from 'node:assert/strict';
import test from 'node:test';
import { create_colors } from '../theme/colors.js';
import { table, table_width } from './table.js';

const colors = create_colors(false);
const columns = [
    { key: 'name', label: 'Name' },
    { key: 'status', label: 'Status' },
];

test('table returns empty string for no rows', () => {
    assert.equal(table([], columns, colors), '');
});

test('table renders a header, divider, and one line per row', () => {
    const rendered = table([{ name: 'alpha', status: 'active' }, { name: 'beta', status: 'stale' }], columns, colors, 80);
    const lines = rendered.split('\n');
    assert.equal(lines.length, 4);
    assert.match(lines[0], /Name/);
    assert.match(lines[0], /Status/);
    assert.match(lines[1], /^─+ +─+$/);
    assert.match(lines[2], /alpha/);
    assert.match(lines[3], /beta/);
});

test('table substitutes a dash for missing values', () => {
    const rendered = table([{ name: 'alpha' }], columns, colors, 80);
    assert.match(rendered, /—/);
});

test('table shrinks wide content toward column minimums', () => {
    const wide = [{ name: 'x'.repeat(200), status: 'active' }];
    const rendered = table(wide, [{ key: 'name', label: 'Name', min: 10 }, { key: 'status', label: 'Status', min: 6 }], colors, 40);
    for (const line of rendered.split('\n')) assert.ok(line.length <= 40, `line too wide: ${line.length}`);
});

test('table_width reports the widest rendered line', () => {
    assert.equal(table_width('ab\nabcde\nxy'), 5);
    assert.equal(table_width('same'), 4);
});
