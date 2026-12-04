import assert from 'node:assert/strict';
import test from 'node:test';
import { canonicalize } from './canonical_json.js';
import { hash_merkle_children, verify_merkle_parent } from './merkle.js';
import { hash_canonical, sha256_hex } from './content_hash.js';

test('sha256_hex is deterministic 64-char hex', () => {
    const h = sha256_hex('abc');
    assert.match(h, /^[0-9a-f]{64}$/);
    assert.equal(h, sha256_hex('abc'));
    assert.notEqual(h, sha256_hex('abd'));
});

test('canonicalize sorts object keys and drops undefined', () => {
    assert.equal(canonicalize({ b: 1, a: 2 }), '{"a":2,"b":1}');
    assert.equal(canonicalize({ a: undefined, b: 1 }), '{"b":1}');
    assert.equal(canonicalize([3, undefined, 1]), '[3,null,1]');
    assert.equal(canonicalize('x'), '"x"');
    assert.equal(canonicalize(null), 'null');
    assert.equal(canonicalize(true), 'true');
    assert.equal(canonicalize(1.5), '1.5');
});

test('canonicalize rejects non-finite numbers and unsupported types', () => {
    assert.throws(() => canonicalize(NaN), /non-finite/);
    assert.throws(() => canonicalize(Infinity), /non-finite/);
    assert.throws(() => canonicalize(() => 1), /unsupported value/);
    assert.throws(() => canonicalize(undefined), /unsupported value/);
    assert.equal(canonicalize(10n), '"10"');
});

test('hash_canonical is key-order independent', () => {
    assert.equal(hash_canonical({ a: 1, b: [2, 3] }), hash_canonical({ b: [2, 3], a: 1 }));
    assert.notEqual(hash_canonical({ a: 1 }), hash_canonical({ a: 2 }));
});

test('hash_merkle_children is order-sensitive, handles empty and odd counts', () => {
    const empty = hash_merkle_children([]);
    assert.match(empty, /^[0-9a-f]{64}$/);
    const one = hash_merkle_children(['a']);
    assert.notEqual(one, empty);
    const two = hash_merkle_children(['a', 'b']);
    assert.notEqual(two, hash_merkle_children(['b', 'a']));
    const three = hash_merkle_children(['a', 'b', 'c']);
    assert.match(three, /^[0-9a-f]{64}$/);
    assert.ok(verify_merkle_parent(two, ['a', 'b']));
    assert.ok(!verify_merkle_parent(two, ['a', 'c']));
    assert.ok(verify_merkle_parent(one, ['a']));
});
