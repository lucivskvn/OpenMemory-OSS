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
*  file  : src/cli/output/output.test.ts
*  usage : golden-string tests for panel rendering and emit branching
*/

import assert from 'node:assert/strict';
import test from 'node:test';
import type { cli_context } from '../context/cli_context.js';
import { create_colors } from '../theme/colors.js';
import { emit } from './pretty.js';
import { panel } from './panel.js';

const colors = create_colors(false);

const context = (overrides: Partial<cli_context> = {}): cli_context => ({
    silent: false,
    json: false,
    pretty: false,
    io: { stdout: () => { }, stderr: () => { }, terminal: false },
    ...overrides,
} as cli_context);

test('panel renders a bordered box with title, wrapped body, and rows', () => {
    const rendered = panel('hello world', colors, { title: 'Greeting', width: 40, rows: [['Key', 'Value']] });
    const lines = rendered.split('\n');
    assert.equal(lines[0].startsWith('╭'), true);
    assert.equal(lines.at(-1)?.startsWith('╰'), true);
    assert.ok(rendered.includes('Greeting'));
    assert.ok(rendered.includes('LongMemory'));
    assert.ok(rendered.includes('hello world'));
    assert.ok(rendered.includes('Key'));
    assert.ok(rendered.includes('Value'));
    for (const line of lines.slice(1, -1)) {
        assert.equal(line.startsWith('│'), true, `body line must be bordered: ${line}`);
        assert.equal(line.endsWith('│'), true);
    }
});

test('panel wraps long content to the inner width and truncates rows', () => {
    const long = 'word '.repeat(60);
    const rendered = panel(long, colors, { width: 40 });
    const body = rendered.split('\n').slice(1, -1);
    assert.ok(body.length > 2, 'long content must wrap into multiple body lines');
    for (const line of body) assert.ok(line.length <= 42, `line exceeds panel width: ${line.length}`);
});

test('panel honors chrome and mark options', () => {
    const plain = panel('x', colors, { chrome: false, width: 40 });
    assert.equal(plain.includes('LongMemory'), false);
    assert.equal(plain.includes('●'), false);
    const unmarked = panel('x', colors, { mark: false, width: 40 });
    assert.equal(unmarked.includes('LongMemory'), false);
    assert.ok(unmarked.includes('●'), 'traffic dots remain without the brand mark');
});

test('panel enforces the minimum width of 32', () => {
    const rendered = panel('x', colors, { width: 10 });
    const top = rendered.split('\n')[0];
    assert.ok(top.length >= 32, `minimum width not enforced: ${top.length}`);
});

test('emit writes JSON in json mode and the human renderer otherwise', () => {
    const out: string[] = [];
    const io = { stdout: (value: string) => out.push(value), stderr: () => { }, terminal: false };
    emit(context({ json: true, io }), { b: 1, a: [2] }, () => 'HUMAN');
    assert.deepEqual(JSON.parse(out[0]), { a: [2], b: 1 });

    out.length = 0;
    emit(context({ json: false, io }), { x: 1 }, () => 'HUMAN OUTPUT');
    assert.equal(out[0], 'HUMAN OUTPUT');
});

test('emit honors silent mode: JSON still prints, human output is suppressed', () => {
    const out: string[] = [];
    const io = { stdout: (value: string) => out.push(value), stderr: () => { }, terminal: false };
    emit(context({ silent: true, json: true, io }), { ok: true }, () => 'HUMAN');
    assert.deepEqual(JSON.parse(out[0]), { ok: true });

    out.length = 0;
    emit(context({ silent: true, json: false, io }), { ok: true }, () => 'HUMAN');
    assert.equal(out.length, 0);
});
