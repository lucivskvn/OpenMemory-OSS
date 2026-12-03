/*
*      __                      __  ___
*     / /   ____  ____  ____ _/  |/  /__  ____ ___  ____  _______  __
*    / /   / __ \/ __ \/ __ `/ /|_/ / _ \/ __ `__ \/ __ \/ ___/ / / /
*   / /___/ /_/ / / / / /_/ / /  / /  __/ / / / / / /_/ / /  / /_/ /
*  /_____/\____/_/ /_/\__, /_/  /_/\___/_/ /_/ /_/ \____/_/   \__, /
*                      /____/                                 /____/
 *
 *  cavira oss (c) 2026  -  nullure (c) 2026
 *  ----------------------------------------------------------
 *  file  : src/server/middleware/rate_limit.test.ts
 *  usage : tests the LongMemory rate limit component
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { fixed_window_rate_limiter } from './rate_limit.js';

const request = (remote: string, forwarded?: string): IncomingMessage =>
    ({ socket: { remoteAddress: remote }, headers: forwarded ? { 'x-forwarded-for': forwarded } : {} }) as unknown as IncomingMessage;

const response = () => {
    const headers = new Map<string, string>();
    return {
        headers,
        setHeader: (key: string, value: string) => headers.set(key, value),
    } as unknown as ServerResponse;
};

test('rate limiter ignores X-Forwarded-For unless trust_proxy is enabled', () => {
    const limiter = new fixed_window_rate_limiter({ enabled: true, window_ms: 60_000, max_requests: 1 });
    limiter.check(request('10.0.0.1', '1.2.3.4'), response());
    assert.throws(() => limiter.check(request('10.0.0.1', '5.6.7.8'), response()));
});

test('rate limiter keys on the rightmost X-Forwarded-For entry when trust_proxy is enabled', () => {
    const limiter = new fixed_window_rate_limiter({ enabled: true, window_ms: 60_000, max_requests: 1, trust_proxy: true });
    limiter.check(request('10.0.0.1', 'spoofed, 1.2.3.4'), response());
    assert.throws(() => limiter.check(request('10.0.0.1', 'spoofed, 1.2.3.4'), response()));
    limiter.check(request('10.0.0.1', 'spoofed, 5.6.7.8'), response());
});
