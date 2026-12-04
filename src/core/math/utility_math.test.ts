import assert from 'node:assert/strict';
import test from 'node:test';
import { clamp01, clamp_probability, logit, memory_utility, safe_log, sigmoid } from './utility.js';
import { apply_contradiction_pressure, blocks_strict_recall, contradiction_pressure, has_unresolved_contradiction, pressure_from_contradictions } from './contradiction.js';
import { fuse_support, update_confidence_with_evidence } from './evidence.js';
import type { Contradiction } from '../types/contradiction.js';

test('utility primitives clamp and stay finite', () => {
    assert.equal(clamp01(-1), 0);
    assert.equal(clamp01(2), 1);
    assert.equal(clamp01(0.5), 0.5);
    assert.ok(clamp_probability(0) > 0);
    assert.ok(clamp_probability(1) < 1);
    assert.ok(Math.abs(sigmoid(0) - 0.5) < 1e-9);
    assert.ok(Math.abs(logit(0.5)) < 1e-9);
    assert.equal(safe_log(0), Math.log(1e-9));
});

test('memory_utility weights recall, relevance, and grounding', () => {
    assert.equal(memory_utility({ recall_frequency: 0, task_relevance: 0, grounding: 0 }), 0);
    assert.equal(memory_utility({ recall_frequency: 1, task_relevance: 1, grounding: 1 }), 1);
    const mid = memory_utility({ recall_frequency: 1, task_relevance: 0, grounding: 0 });
    assert.ok(Math.abs(mid - 0.4) < 1e-9);
    assert.equal(memory_utility({ recall_frequency: 2, task_relevance: 2, grounding: 2 }), 1);
});

test('contradiction_pressure takes the max unresolved severity*confidence product', () => {
    assert.equal(contradiction_pressure([]), 0);
    const signals = [
        { severity: 0.5, confidence: 0.5, unresolved: true },
        { severity: 0.9, confidence: 0.9, unresolved: true },
        { severity: 1, confidence: 1, unresolved: false },
    ];
    assert.equal(contradiction_pressure(signals), 0.81);
    assert.equal(has_unresolved_contradiction([
        { resolved: true } as Contradiction,
        { resolved: false } as Contradiction,
    ]), true);
    assert.equal(blocks_strict_recall(0.5, 0.4), true);
    assert.equal(blocks_strict_recall(0.4, 0.4), false);
});

test('pressure_from_contradictions uses max endpoint confidence and resolved flag', () => {
    const contradictions = [
        { node_a: 'a', node_b: 'b', severity: 0.5, resolved: false },
        { node_a: 'c', node_b: 'd', severity: 0.8, resolved: true },
    ] as Contradiction[];
    const confidence_of = (id: string) => (id === 'a' ? 0.6 : 0.9);
    assert.equal(pressure_from_contradictions(contradictions, confidence_of), 0.45);
});

test('apply_contradiction_pressure lowers confidence via logit shift', () => {
    assert.ok(apply_contradiction_pressure(0.9, 0) > 0.9 - 1e-9 || Math.abs(apply_contradiction_pressure(0.9, 0) - 0.9) < 1e-6);
    const pressured = apply_contradiction_pressure(0.9, 2);
    assert.ok(pressured < 0.9);
    assert.ok(pressured > 0);
    assert.equal(apply_contradiction_pressure(0.5, 0), 0.5);
});

test('update_confidence_with_evidence accumulates log-likelihood evidence', () => {
    const supportive = update_confidence_with_evidence({
        prior: 0.5,
        evidence: [{ source_reliability: 1, likelihood_ratio: 10 }],
    });
    assert.ok(supportive > 0.9);
    const contradictory = update_confidence_with_evidence({
        prior: 0.9,
        evidence: [{ source_reliability: 1, likelihood_ratio: 0.01 }],
    });
    assert.ok(contradictory < 0.2);
    const neutral = update_confidence_with_evidence({ prior: 0.5, evidence: [{ source_reliability: 0, likelihood_ratio: 100 }] });
    assert.equal(neutral, 0.5);
    const penalized = update_confidence_with_evidence({
        prior: 0.8,
        evidence: [{ source_reliability: 1, likelihood_ratio: 5 }],
        conflict_penalty: 3,
        age_penalty: 1,
    });
    assert.ok(penalized < 0.8);
});

test('fuse_support is update_confidence_with_evidence over evidence list', () => {
    const supports = [{ source_reliability: 1, likelihood_ratio: 3 }, { source_reliability: 0.5, likelihood_ratio: 2 }];
    assert.equal(fuse_support(0.5, supports), update_confidence_with_evidence({ prior: 0.5, evidence: supports }));
});
