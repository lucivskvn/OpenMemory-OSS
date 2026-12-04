import assert from 'node:assert/strict';
import test from 'node:test';
import { as_store_error_boundary, store_error, to_store_error } from './errors.js';

test('to_store_error preserves an existing store_error', () => {
    const original = new store_error('load_nodes', 'boom');
    assert.equal(to_store_error(original, 'other'), original);
});

test('to_store_error wraps plain errors with operation and cause', () => {
    const wrapped = to_store_error(new Error('disk full'), 'save_node');
    assert.ok(wrapped instanceof store_error);
    assert.equal(wrapped.operation, 'save_node');
    assert.equal(wrapped.message, 'disk full');
    assert.ok(wrapped.cause instanceof Error);
});

test('to_store_error stringifies non-error values', () => {
    const wrapped = to_store_error('nope', 'op');
    assert.ok(wrapped instanceof store_error);
    assert.equal(wrapped.message, 'nope');
});

test('boundary wraps synchronous throws as store_error', () => {
    const store = as_store_error_boundary({
        load() { throw new Error('corrupt row'); },
        ok() { return 42; },
    });
    assert.throws(() => store.load(), (error: unknown) => error instanceof store_error && error.operation === 'load');
    assert.equal(store.ok(), 42);
});

test('boundary wraps rejected promises as store_error', async () => {
    const store = as_store_error_boundary({
        async load() { throw new Error('readonly database'); },
    });
    await assert.rejects(store.load(), (error: unknown) => error instanceof store_error && error.operation === 'load');
});

test('boundary passes store_error through unwrapped', async () => {
    const inner = new store_error('save_node', 'already typed');
    const store = as_store_error_boundary({
        fail() { throw inner; },
        async fail_async() { throw inner; },
    });
    assert.throws(() => store.fail(), (error: unknown) => error === inner);
    await assert.rejects(store.fail_async(), (error: unknown) => error === inner);
});

test('boundary exposes non-function properties unchanged', () => {
    const store = as_store_error_boundary({ kind: 'sqlite' as const, count: 3 });
    assert.equal(store.kind, 'sqlite');
    assert.equal(store.count, 3);
});
