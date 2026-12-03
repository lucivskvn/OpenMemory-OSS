/*
*      __                      __  ___
*     / /   ____  ____  ____ _/  |/  /__  ____ ___  ____  _______  __
*    / /   / __ \/ __ \/ __ `/ /|_/ / _ \/ __ `__ \/ __ \/ ___/ / / /
*   / /___/ /_/ / / / / /_/ / /  / /  __/ / / / / / /_/ / /  / /_/ /
*  /_____/\____/_/ /_/\__, /_/  /_/\___/_/ /_/ /_\/\____/_/   \__, /
*                     /____/                                 /____/
 *
 *  cavira oss (c) 2026  -  nullure (c) 2026
 *  ----------------------------------------------------------
 *  file  : src/connectors/local/markdown_parser.test.ts
 *  usage : tests markdown section extraction for connector imports
 */


import test from 'node:test';
import assert from 'node:assert/strict';
import { parse_markdown_sections } from './markdown_parser.js';

test('returns the whole document when it has no headings', () => {
    const sections = parse_markdown_sections('just some text\nmore text');
    assert.equal(sections.length, 1);
    assert.equal(sections[0].key, 'document');
    assert.equal(sections[0].content, 'just some text\nmore text');
});

test('keeps preamble content that precedes the first heading', () => {
    const sections = parse_markdown_sections('intro paragraph\n\n# Title\n\nbody text');
    assert.equal(sections.length, 2);
    assert.equal(sections[0].key, 'preamble:1');
    assert.equal(sections[0].heading, 'Preamble');
    assert.equal(sections[0].content, 'intro paragraph');
    assert.equal(sections[1].heading, 'Title');
    assert.ok(sections[1].content.includes('body text'));
});

test('skips the preamble slot when the document starts with a heading', () => {
    const sections = parse_markdown_sections('# Title\n\nbody');
    assert.equal(sections.length, 1);
    assert.equal(sections[0].heading, 'Title');
});

test('ignores headings inside fenced code blocks', () => {
    const sections = parse_markdown_sections('# Real\n\n```\n# not a heading\n```\n\ntext');
    assert.equal(sections.length, 1);
    assert.equal(sections[0].heading, 'Real');
    assert.ok(sections[0].content.includes('# not a heading'));
});

test('nests section paths by heading level', () => {
    const sections = parse_markdown_sections('# A\n\n## B\n\n### C\n\n## D');
    assert.deepEqual(sections.map((section) => section.path), [['A'], ['A', 'B'], ['A', 'B', 'C'], ['A', 'D']]);
});
