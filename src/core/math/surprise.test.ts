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
*  file  : src/core/math/surprise.test.ts
*  usage : checks prediction surprise and distribution novelty scoring
*/

import assert from 'node:assert/strict';
import test from 'node:test';
import { novelty_score, novelty_surprise, prediction_surprise } from './surprise.js';

test('prediction_surprise is -log(p) clamped to a safe probability', () => {
    assert.ok(prediction_surprise(1) < 1e-5);
    assert.ok(Math.abs(prediction_surprise(0.5) - Math.LN2) < 1e-12);
    assert.equal(prediction_surprise(0), prediction_surprise(1e-6));
    assert.ok(Number.isFinite(prediction_surprise(2)));
});

test('novelty_score is 1 for an empty distribution and 0 for an identical vector', () => {
    assert.equal(novelty_score([1, 0], []), 1);
    assert.equal(novelty_score([1, 0], [[1, 0]]), 0);
    assert.equal(novelty_score([1, 0], [[-1, 0]]), 1);
});

test('novelty_score uses the closest distribution member and clamps to [0,1]', () => {
    const near = novelty_score([1, 0], [[0.9, 0.1], [0, 1]]);
    assert.ok(near > 0 && near < 1);
    assert.equal(novelty_score([], [[1]]), 1);
    assert.equal(novelty_score([1, 2], [[1]]), 1);
});

test('novelty_surprise maps novelty through prediction surprise', () => {
    const surprise = novelty_surprise([1, 0], [[1, 0]]);
    assert.ok(surprise > 0);
    assert.ok(novelty_surprise([1, 0], []) === prediction_surprise(0));
});
