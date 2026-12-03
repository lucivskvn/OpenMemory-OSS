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
 *  file  : src/connectors/transports/base.ts
 *  usage : implements the LongMemory base component
 */


import { lookup } from 'node:dns/promises';
import type { source_adapter, source_capability, source_context, source_credentials, source_document, source_page, source_query } from './types.js';

export class connector_transport_error extends Error {
    constructor(readonly code: string, message: string, readonly source_id: string, readonly status: number | null = null, readonly retryable = false) {
        super(message);
    }
}

export type connector_transport_options = {
    max_retries?: number;
    requests_per_second?: number;
    retry_base_ms?: number;
    timeout_ms?: number;
    fetch?: typeof fetch;
    allow_private_hosts?: boolean;
};

const max_redirects = 5;

const private_ipv4 = (ip: string): boolean => {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false;
    const [a, b] = parts;
    return a === 0 || a === 10 || a === 127
        || (a === 100 && b >= 64 && b <= 127)
        || (a === 169 && b === 254)
        || (a === 172 && b >= 16 && b <= 31)
        || (a === 192 && b === 0)
        || (a === 192 && b === 168)
        || (a === 198 && (b === 18 || b === 19))
        || a >= 224;
};

const private_ipv6 = (ip: string): boolean => {
    const lower = ip.toLowerCase();
    if (lower === '::' || lower === '::1') return true;
    if (lower.startsWith('fc') || lower.startsWith('fd')) return true;
    if (/^fe[89ab][0-9a-f]?:/.test(lower)) return true;
    const dotted = lower.match(/::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/);
    if (dotted) return private_ipv4(dotted[1]);
    const hex = lower.match(/::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (hex) {
        const high = parseInt(hex[1], 16);
        const low = parseInt(hex[2], 16);
        return private_ipv4(`${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`);
    }
    return false;
};

const private_address = (ip: string): boolean => ip.includes(':') ? private_ipv6(ip) : private_ipv4(ip);

export abstract class connector_transport implements source_adapter {
    abstract readonly id: string;
    abstract readonly display_name: string;
    abstract readonly capabilities: readonly source_capability[];
    protected credentials: source_credentials = {};
    protected connected = false;
    protected readonly fetcher: typeof fetch;
    protected readonly max_retries: number;
    protected readonly retry_base_ms: number;
    protected readonly timeout_ms: number;
    private readonly interval_ms: number;
    private next_request_at = 0;
    private readonly allow_private_hosts: boolean;

    constructor(options: connector_transport_options = {}) {
        this.fetcher = options.fetch ?? fetch;
        this.max_retries = options.max_retries ?? 3;
        this.retry_base_ms = options.retry_base_ms ?? 250;
        this.timeout_ms = options.timeout_ms ?? 30_000;
        this.interval_ms = 1_000 / Math.max(0.1, options.requests_per_second ?? 10);
        this.allow_private_hosts = options.allow_private_hosts ?? false;
    }

    async connect(credentials: source_credentials = {}, context: source_context = {}): Promise<void> {
        context.signal?.throwIfAborted();
        this.credentials = { ...credentials };
        await this.on_connect(context);
        this.connected = true;
    }

    async disconnect(): Promise<void> {
        await this.on_disconnect();
        this.connected = false;
        this.credentials = {};
    }

    async list(query: source_query = {}, context: source_context = {}): Promise<source_page> {
        await this.ensure_connected(context);
        return this.with_retry(() => this.list_items(query, context), context);
    }

    async fetch(item_id: string, context: source_context = {}): Promise<source_document> {
        await this.ensure_connected(context);
        return this.with_retry(() => this.fetch_item(item_id, context), context);
    }

    protected async on_connect(_context: source_context): Promise<void> {}
    protected async on_disconnect(): Promise<void> {}
    protected abstract list_items(query: source_query, context: source_context): Promise<source_page>;
    protected abstract fetch_item(item_id: string, context: source_context): Promise<source_document>;

    protected async request(url: string | URL, init: RequestInit = {}, context: source_context = {}): Promise<Response> {
        await this.throttle(context.signal);
        const timeout = AbortSignal.timeout(this.timeout_ms);
        const signal = context.signal ? AbortSignal.any([context.signal, timeout]) : timeout;
        let current = url;
        let method = init.method ?? 'GET';
        let body = init.body;
        const headers = new Headers(init.headers);
        for (let hop = 0; hop <= max_redirects; hop++) {
            const target = await this.validated_url(current);
            const response = await this.fetcher(target, { ...init, method, body, headers, redirect: 'manual', signal });
            const location = response.headers.get('location');
            if (!location || ![301, 302, 303, 307, 308].includes(response.status)) {
                if (response.ok || response.status === 304) return response;
                const retryable = response.status === 408 || response.status === 429 || response.status >= 500;
                const detail = (await response.text()).slice(0, 1_000);
                throw new connector_transport_error('http_error', `${response.status} ${response.statusText}${detail ? `: ${detail}` : ''}`, this.id, response.status, retryable);
            }
            await response.body?.cancel().catch(() => undefined);
            if (hop === max_redirects) {
                throw new connector_transport_error('too_many_redirects', `exceeded ${max_redirects} redirects for ${this.id}`, this.id, null, false);
            }
            const next = new URL(location, target);
            if (response.status === 303 || ((response.status === 301 || response.status === 302) && method === 'POST')) {
                method = 'GET';
                body = undefined;
                headers.delete('content-length');
                headers.delete('content-type');
            }
            current = next;
        }
        throw new connector_transport_error('too_many_redirects', `exceeded ${max_redirects} redirects for ${this.id}`, this.id, null, false);
    }

    private async validated_url(url: string | URL): Promise<URL> {
        const parsed = url instanceof URL ? url : new URL(url);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
            throw new connector_transport_error('invalid_url', `${this.id} only supports http(s) sources, got ${parsed.protocol}`, this.id);
        }
        if (!this.allow_private_hosts) await this.assert_public_host(parsed.hostname);
        return parsed;
    }

    private async assert_public_host(hostname: string): Promise<void> {
        const host = hostname.replace(/^\[|\]$/g, '');
        if (host === 'localhost' || host.endsWith('.localhost')) {
            throw new connector_transport_error('blocked_address', `${this.id} refused loopback host ${hostname}`, this.id);
        }
        if (/^\d+\.\d+\.\d+\.\d+$/.test(host) || host.includes(':')) {
            if (private_address(host)) {
                throw new connector_transport_error('blocked_address', `${this.id} refused private address ${hostname}`, this.id);
            }
            return;
        }
        let addresses: { address: string }[];
        try {
            addresses = await lookup(host, { all: true });
        } catch {
            return;
        }
        if (addresses.some((entry) => private_address(entry.address))) {
            throw new connector_transport_error('blocked_address', `${this.id} refused ${hostname} resolving to a private address`, this.id);
        }
    }

    protected credential(name: string, env_names: readonly string[] = []): string | undefined {
        return this.credentials[name] ?? env_names.map((key) => process.env[key]).find((value) => value !== undefined);
    }

    private async ensure_connected(context: source_context): Promise<void> {
        if (!this.connected) await this.connect({}, context);
    }

    private async throttle(signal?: AbortSignal): Promise<void> {
        signal?.throwIfAborted();
        const now = Date.now();
        const delay = Math.max(0, this.next_request_at - now);
        this.next_request_at = Math.max(now, this.next_request_at) + this.interval_ms;
        if (!delay) return;
        await new Promise<void>((resolve, reject) => {
            const timer = setTimeout(resolve, delay);
            signal?.addEventListener('abort', () => {
                clearTimeout(timer);
                reject(signal.reason);
            }, { once: true });
        });
    }

    private async with_retry<T>(operation: () => Promise<T>, context: source_context): Promise<T> {
        let last: unknown;
        for (let attempt = 0; attempt <= this.max_retries; attempt++) {
            context.signal?.throwIfAborted();
            try {
                return await operation();
            } catch (error) {
                last = error;
                const retryable = error instanceof connector_transport_error && error.retryable;
                if (!retryable || attempt === this.max_retries) throw error;
                const delay = this.retry_base_ms * 2 ** attempt + Math.floor(Math.random() * 50);
                await new Promise((resolve) => setTimeout(resolve, delay));
            }
        }
        throw last;
    }
}