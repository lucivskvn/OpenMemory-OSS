/*
*      __                      __  ___
*     / /   ____  ____  ____ _/  |/  /__  ____ ___  ____  _______  __
*    / /   / __ `/ __ `/ __ `/ /|_/ / _ / __ `__ / __ / ___/ / / /
*   / /___/ /_/ / / / / /_/ / /  / /  __/ / / / / / /_/ / /  / /_/ /
*  /_____/\____/_/ /_/\__, /_/  /_/\___/_/ /_/ /_/ /____/_/   \__, /
*                      /____/                                 /____/
*
*  cavira oss (c) 2026  -  nullure (c) 2026
*  ----------------------------------------------------------
*  file  : src/core/engine/claim_extractor.test.ts
*  usage  : verifies claim extraction, conflict detection, and rendering
*/

import assert from 'node:assert/strict';
import test from 'node:test';
import { claims_conflict, extract_claims, render_claim, summarize_claims, type ExtractedClaim } from './claim_extractor.js';

test('extract_claims classifies preferences with mode topics', () => {
    const claims = extract_claims('I prefer dark mode instead of light mode.');
    const pref = claims.find((claim) => claim.kind === 'preference');
    assert.ok(pref);
    assert.equal(pref.predicate, 'prefers');
    assert.equal(pref.topic, 'preference:mode');
});

test('extract_claims reads first-person profile statements', () => {
    const named = extract_claims('Hi, my name is Ada Lovelace.').find((claim) => claim.predicate === 'name');
    assert.ok(named);
    assert.equal(named.object, 'ada lovelace');

    const located = extract_claims('I am currently in Berlin.').find((claim) => claim.predicate === 'located_in');
    assert.ok(located);
    assert.equal(located.object, 'berlin');
});

test('extract_claims reads copula facts and detects subject-scoped topics', () => {
    const claims = extract_claims('The deploy window is Tuesday.');
    const fact = claims.find((claim) => claim.predicate === 'is');
    assert.ok(fact);
    assert.equal(fact.subject, 'the deploy window');
    assert.equal(fact.object, 'tuesday');
    assert.equal(fact.topic, 'is:the deploy window');
});

test('extract_claims expands markdown tables into per-cell fact claims', () => {
    const claims = extract_claims('| Service | Owner | Port |\n| --- | --- | --- |\n| api | team-a | 8080 |');
    const owner = claims.find((claim) => claim.predicate === 'table:owner');
    assert.ok(owner);
    assert.equal(owner.subject, 'api');
    assert.equal(owner.object, 'team-a');
    assert.equal(owner.statement, 'api: owner = team-a');
});

test('claims_conflict fires only on the same topic with a different object', () => {
    const left: ExtractedClaim = { kind: 'fact', statement: 'a', subject: 's', predicate: 'is', object: 'x', topic: 'is:s' };
    const conflict: ExtractedClaim = { ...left, object: 'y' };
    const other_topic: ExtractedClaim = { ...left, topic: 'is:t' };
    assert.equal(claims_conflict(left, conflict), true);
    assert.equal(claims_conflict(left, other_topic), false);
    assert.equal(claims_conflict(left, left), false);
});

test('render_claim formats table claims without a duplicated predicate', () => {
    const claim: ExtractedClaim = { kind: 'fact', statement: 'api: owner = team-a', subject: 'api', predicate: 'table:owner', object: 'team-a', topic: 'table:api:owner' };
    assert.equal(render_claim(claim), 'api: owner = team-a');
    const plain: ExtractedClaim = { ...claim, predicate: 'is' };
    assert.equal(render_claim(plain), 'api is team-a');
});

test('summarize_claims dedupes, caps at the limit, and prefixes speaker/time labels', () => {
    const claim = (object: string): ExtractedClaim => ({ kind: 'fact', statement: `s is ${object}`, subject: 's', predicate: 'is', object, topic: 'is:s' });
    const many = Array.from({ length: 40 }, (_, index) => claim(`v${index}`));
    const summary = summarize_claims(many);
    assert.equal(summary.split('; ').length, 32);

    const labeled = summarize_claims([claim('x'), claim('x')], 32, { speaker: 'alice', observed_at: 0 });
    assert.match(labeled, /^\[1970-01-01T00:00:00\.000Z alice\] s is x$/);
    assert.equal(summarize_claims([]), '');
});
