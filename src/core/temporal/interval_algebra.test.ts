/*
*      __                      __  ___
*     / /   ____  ____  ____ _/  |/  /__  ____ ___  ____  _______  __
*    / /   / __ `/ __ `/ __ `/ /|_/ / _ \/ __ `__ \/ __ \/ ___/ / / /
*   / /___/ /_/ / / / / /_/ / /  / /  __/ / / / / / /_/ / /  / /_/ /
*  /_____/\____/_/ /_/\__, /_/  /_/\___/_/ /_/ /_/ /____/_/   \__, /
                     /____/                                 /____/
*
*  cavira oss (c) 2026  -  nullure (c) 2026
*  ----------------------------------------------------------
*  file  : src/core/temporal/interval_algebra.test.ts
*  usage : checks interval ordering, overlap, containment, and equality relations
*/

import assert from 'node:assert/strict';
import test from 'node:test';
import { after, before, contains, during, equals, overlaps, type Interval } from './interval_algebra.js';

const iv = (start: number, end: number | null): Interval => ({ start, end });

test('before/after order intervals with open ends treated as infinite', () => {
    assert.ok(before(iv(0, 5), iv(5, 10)));
    assert.ok(!before(iv(0, 6), iv(5, 10)));
    assert.ok(before(iv(0, null), iv(Number.MAX_SAFE_INTEGER, null)) === false);
    assert.ok(after(iv(5, 10), iv(0, 5)));
    assert.ok(!after(iv(0, 5), iv(5, 10)));
});

test('overlaps requires strict interior intersection', () => {
    assert.ok(overlaps(iv(0, 10), iv(5, 15)));
    assert.ok(!overlaps(iv(0, 5), iv(5, 10)));
    assert.ok(overlaps(iv(0, null), iv(100, 200)));
    assert.ok(!overlaps(iv(0, 1), iv(2, 3)));
});

test('during/contains express interval containment including open ends', () => {
    assert.ok(during(iv(2, 8), iv(0, 10)));
    assert.ok(!during(iv(0, 10), iv(2, 8)));
    assert.ok(contains(iv(0, 10), iv(2, 8)));
    assert.ok(contains(iv(0, null), iv(2, 8)));
    assert.ok(!contains(iv(2, 8), iv(0, null)));
    assert.ok(during(iv(2, 8), iv(2, 8)));
});

test('equals compares starts and effective ends', () => {
    assert.ok(equals(iv(0, 5), iv(0, 5)));
    assert.ok(equals(iv(0, null), iv(0, Number.POSITIVE_INFINITY)));
    assert.ok(!equals(iv(0, 5), iv(0, 6)));
    assert.ok(!equals(iv(0, null), iv(1, null)));
});
