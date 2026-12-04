/*
*      __                      __  ___
*     / /   ____  ____  ____ _/  |/  /__  ____ ___  ____  _______  __
*    / /   / __ `/ __ `/ __ `/ /|_/ / _ / __ `__ / __ / ___/ / / /
*   / /___/ /_/ / / / / /_/ / /  / /  __/ / / / / / /_/ / /  / /_/ /
*  /_____/\____/_/ /_//____/_/   \__, /
*                      /____/                                 /____/
*
*  cavira oss (c) 2026  -  nullure (c) 2026
*  ----------------------------------------------------------
*  file  : src/server/middleware/cors.test.ts
*  usage  : verifies CORS origin gating and preflight handling
*/

import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { apply_cors } from './cors.js';

const request = (origin: string | undefined, method = 'GET'): IncomingMessage =>
    ({ headers: origin === undefined ? {} : { origin }, method }) as unknown as IncomingMessage;

const response = () => {
    const res = new EventEmitter() as ServerResponse & { headers: Record<string, string>; statusCode: number; ended: boolean };
    res.headers = {};
    res.statusCode = 200;
    res.ended = false;
    res.setHeader = ((key: string, value: string) => { res.headers[key.toLowerCase()] = value; }) as never;
    res.end = (() => { res.ended = true; }) as never;
    return res;
};

test('apply_cors returns false and sets no headers without an Origin header', () => {
    const res = response();
    assert.equal(apply_cors(request(undefined), res, ['*']), false);
    assert.deepEqual(res.headers, {});
});

test('apply_cors rejects origins outside the allowlist', () => {
    const res = response();
    assert.equal(apply_cors(request('https://evil.example.com'), res, ['https://app.example.com']), false);
    assert.equal(res.headers['access-control-allow-origin'], undefined);
});

test('apply_cors reflects a whitelisted origin and sets the full header set', () => {
    const res = response();
    assert.equal(apply_cors(request('https://app.example.com'), res, ['https://app.example.com']), false);
    assert.equal(res.headers['access-control-allow-origin'], 'https://app.example.com');
    assert.equal(res.headers['vary'], 'Origin');
    assert.match(res.headers['access-control-allow-methods'], /POST/);
    assert.equal(res.ended, false, 'non-OPTIONS requests continue to the handler');
});

test('apply_cors wildcard config emits a literal star', () => {
    const res = response();
    apply_cors(request('https://anything.example.com'), res, ['*']);
    assert.equal(res.headers['access-control-allow-origin'], '*');
});

test('apply_cors answers OPTIONS preflights with 204 and ends the response', () => {
    const res = response();
    assert.equal(apply_cors(request('https://app.example.com', 'OPTIONS'), res, ['https://app.example.com']), true);
    assert.equal(res.statusCode, 204);
    assert.equal(res.ended, true);
});
