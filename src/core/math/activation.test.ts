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
*  file  : src/core/math/activation.test.ts
*  usage : checks base activation spreading and term composition
*/

import assert from 'node:assert/strict';
import test from 'node:test';
import { activation, base_activation, compute_activation } from './activation.js';

test('base_activation sums power-law recency and returns -Infinity for no accesses', () => {
    assert.equal(base_activation([]), Number.NEGATIVE_INFINITY);
    const single = base_activation([1]);
    assert.equal(single, 0);
    const two = base_activation([1, 1]);
    assert.ok(Math.abs(two - Math.log(2)) < 1e-12);
    assert.ok(base_activation([2]) < base_activation([1]));
});

test('base_activation clamps near-zero times and honors the decay exponent', () => {
    assert.equal(base_activation([0]), base_activation([1e-6]));
    assert.ok(base_activation([2], 1) < base_activation([2], 0.5));
});

test('activation adds context terms and subtracts the contradiction penalty', () => {
    const value = activation({ base: 1, context_association: 2, task_relevance: 3, grounding_relevance: 4, contradiction_penalty: 5 });
    assert.equal(value, 5);
});

test('compute_activation composes base activation with the remaining terms', () => {
    const value = compute_activation([1], { context_association: 0, task_relevance: 0, grounding_relevance: 0, contradiction_penalty: 0 });
    assert.equal(value, 0);
});
