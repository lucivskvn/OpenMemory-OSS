/*
*      __                      __  ___
*     / /   ____  ____  ____ _/  |/  /__  ____ ___  ____  _______  __
*    / /   / __ \/ __ \/ __ `/ /|_/ / _ \/ __ `__ \/ __ \/ ___/ / / /
*   / /___/ /_/ / / / / /_/ / /  / /  __/ / / / / / /_/ / /  / /_/ /
*  /_____/\____/_/ /_/\__, /_/  /_/\___/_/ /_/ /_/\____/_/   \__, /
                     /____/                                 /____/
 *
 *  cavira oss (c) 2026  -  nullure (c) 2026
 *  ----------------------------------------------------------
 *  file  : src/server/middleware/rate_limit.ts
 *  usage : implements the LongMemory rate limit component
 */


import type { IncomingMessage, ServerResponse } from 'node:http';
import { api_error } from './errors.js';

export type rate_limit_config = { enabled: boolean; window_ms: number; max_requests: number; trust_proxy?: boolean };
type bucket = { count: number; reset_at: number };

const MAX_BUCKETS = 50_000;

export class fixed_window_rate_limiter {
    private readonly buckets = new Map<string, bucket>();
    constructor(private readonly config: rate_limit_config, private readonly now = Date.now) {}

    private client_key(request: IncomingMessage): string {
        if (this.config.trust_proxy) {
            // Rightmost X-Forwarded-For entry is the address our trusted proxy observed;
            // earlier entries are client-supplied and spoofable.
            const forwarded = request.headers['x-forwarded-for'];
            const value = Array.isArray(forwarded) ? forwarded[forwarded.length - 1] : forwarded;
            const last = value?.split(',').at(-1)?.trim();
            if (last) return last;
        }
        return request.socket.remoteAddress ?? 'unknown';
    }

    check(request: IncomingMessage, response: ServerResponse): void {
        if (!this.config.enabled) return;
        const at = this.now();
        const key = this.client_key(request);
        let value = this.buckets.get(key);
        if (!value || value.reset_at <= at) value = { count: 0, reset_at: at + this.config.window_ms };
        value.count++;
        this.buckets.set(key, value);
        const remaining = Math.max(0, this.config.max_requests - value.count);
        response.setHeader('x-ratelimit-limit', String(this.config.max_requests));
        response.setHeader('x-ratelimit-remaining', String(remaining));
        response.setHeader('x-ratelimit-reset', String(Math.ceil(value.reset_at / 1_000)));
        if (value.count > this.config.max_requests) {
            response.setHeader('retry-after', String(Math.max(1, Math.ceil((value.reset_at - at) / 1_000))));
            throw new api_error(429, 'rate_limit_exceeded', 'Too many requests');
        }
        if (this.buckets.size > 10_000) {
            for (const [id, current] of this.buckets) if (current.reset_at <= at) this.buckets.delete(id);
            // trust_proxy lets callers rotate X-Forwarded-For, so expired-window sweeping
            // alone cannot bound the map; evict oldest entries past a hard cap.
            for (const id of this.buckets.keys()) {
                if (this.buckets.size <= MAX_BUCKETS) break;
                this.buckets.delete(id);
            }
        }
    }
}