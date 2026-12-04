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
*  file  : src/core/math/decay.test.ts
*  usage : checks retention, decay rate, and reinforcement-weighted memory decay
*/

import assert from 'node:assert/strict';
import test from 'node:test';
import { decay_rate, memory_weight, retention, type RetentionSignals } from './decay.js';

const signals = (overrides: Partial<RetentionSignals> = {}): RetentionSignals => ({
    importance: 0, surprise: 0, grounding: 0, emotional_intensity: 0,
    utility: 0, confirmation: 0, noise: 0, ...overrides,
});

test('retention is a sigmoid over positive signals minus noise', () => {
    assert.equal(retention(signals()), 0.5);
    assert.ok(retention(signals({ importance: 2 })) > 0.5);
    assert.ok(retention(signals({ noise: 2 })) < 0.5);
    assert.ok(retention(signals({ importance: 10, noise: 10 })) === retention(signals()));
});

test('decay_rate scales with noise and conflict and shrinks with retention and reinforcement', () => {
    const base = { base_lambda: 0.1, noise: 0, conflict: 0, retention: 0, reinforcement: 0 };
    assert.equal(decay_rate(base), 0.1);
    assert.ok(decay_rate({ ...base, noise: 1 }) > decay_rate(base));
    assert.ok(decay_rate({ ...base, conflict: 1 }) > decay_rate(base));
    assert.ok(decay_rate({ ...base, retention: 1 }) < decay_rate(base));
    assert.ok(decay_rate({ ...base, reinforcement: 1 }) < decay_rate(base));
});

test('memory_weight decays exponentially and pulses only after they occur', () => {
    const plain = memory_weight({ w0: 1, lambda: 0.5, delta_t: 2 });
    assert.ok(Math.abs(plain - Math.exp(-1)) < 1e-12);

    const pulsed = memory_weight({
        w0: 1, lambda: 0.5, delta_t: 2,
        pulses: [{ at_delta: 1, amplitude: 0.5 }, { at_delta: 5, amplitude: 9 }],
    });
    const expected = Math.exp(-1) + 0.5 * Math.exp(-0.5);
    assert.ok(Math.abs(pulsed - expected) < 1e-12);
});
