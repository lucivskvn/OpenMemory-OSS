import assert from 'node:assert/strict';
import test from 'node:test';
import {
    aws_bedrock_embedding_provider,
    create_named_embedding_provider,
    gemini_embedding_provider,
    local_http_embedding_provider,
    nvidia_embedding_provider,
    ollama_embedding_provider,
    openai_embedding_provider,
    siray_embedding_provider,
    synthetic_embedding_provider,
} from './providers.js';
import { normalize_embedding_vector, request_json } from './utility.js';
import { load_embedding_environment } from './environment.js';
import type { embedding_provider_config } from './types.js';

const config = (overrides: Partial<embedding_provider_config> = {}): embedding_provider_config => ({
    provider: 'synthetic',
    fallback: [],
    tier: 'deep',
    dimension: 4,
    timeout_ms: 1000,
    max_retries: 0,
    retry_base_ms: 0,
    openai_api_key: 'sk-test',
    openai_base_url: 'https://api.openai.test/v1',
    openai_model: 'text-embedding-3-small',
    gemini_api_key: 'gm-test',
    gemini_base_url: 'https://gemini.test/v1beta',
    gemini_model: 'gemini-embedding-001',
    gemini_inputs_per_minute: 0,
    nvidia_api_key: 'nv-test',
    nvidia_base_url: 'https://nvidia.test/v1',
    nvidia_model: 'nvidia/nemotron-3-embed-1b',
    ollama_url: 'http://ollama.test:11434',
    ollama_model: 'nomic-embed-text',
    aws_region: 'us-east-1',
    aws_model: 'amazon.titan-embed-text-v2:0',
    siray_api_key: 'sr-test',
    siray_base_url: 'https://siray.test/v1',
    siray_model: 'text-embedding-3-small',
    local_url: 'https://local.test/embed',
    local_model: 'local-model',
    ...overrides,
});

type FetchCall = { url: string; init: RequestInit };
const fetch_stub = (handler: (call: FetchCall) => Response | Promise<Response>) => {
    const calls: FetchCall[] = [];
    const fetcher = (async (url: any, init: any) => {
        const call = { url: String(url), init: init as RequestInit };
        calls.push(call);
        return handler(call);
    }) as typeof fetch;
    return { fetcher, calls };
};
const json_response = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

test('normalize_embedding_vector validates, resizes, and normalizes', () => {
    assert.throws(() => normalize_embedding_vector([], 4), /empty vector/);
    assert.throws(() => normalize_embedding_vector('x', 4), /empty vector/);
    assert.throws(() => normalize_embedding_vector([1, 'x'], 4), /non-finite/);
    const padded = normalize_embedding_vector([3, 4], 4);
    assert.deepEqual(padded, [0.6, 0.8, 0, 0]);
    const truncated = normalize_embedding_vector([1, 0, 0, 0, 99], 3);
    assert.equal(truncated.length, 3);
    const zero = normalize_embedding_vector([0, 0], 2);
    assert.deepEqual(zero, [0, 0]);
});

test('request_json returns parsed json and retries retryable statuses', async () => {
    const { fetcher, calls } = fetch_stub((call) => {
        if (calls.length === 1) return json_response({ error: 'boom' }, 500);
        return json_response({ ok: true });
    });
    const result = await request_json(fetcher, 'https://x.test', { method: 'POST' }, { timeout_ms: 1000, max_retries: 2, retry_base_ms: 0 });
    assert.deepEqual(result, { ok: true });
    assert.equal(calls.length, 2);

    const failing = fetch_stub(() => json_response({ error: 'no' }, 400));
    await assert.rejects(
        request_json(failing.fetcher, 'https://x.test', {}, { timeout_ms: 1000, max_retries: 2, retry_base_ms: 0 }),
        /400/,
    );
    assert.equal(failing.calls.length, 1);
});

test('request_json retries network TypeErrors up to max_retries', async () => {
    let attempts = 0;
    const fetcher = (async () => {
        attempts++;
        if (attempts < 3) throw new TypeError('fetch failed');
        return json_response({ done: true });
    }) as typeof fetch;
    const result = await request_json(fetcher, 'https://x.test', {}, { timeout_ms: 1000, max_retries: 3, retry_base_ms: 0 });
    assert.deepEqual(result, { done: true });
    assert.equal(attempts, 3);
});

test('openai provider posts embeddings request and falls back without dimensions', async () => {
    const { fetcher, calls } = fetch_stub((call) => {
        const body = JSON.parse(String(call.init.body));
        if (body.dimensions !== undefined) {
            return json_response({ error: { message: 'unsupported dimensions parameter' } }, 400);
        }
        return json_response({ data: [{ embedding: [3, 4, 0, 0] }] });
    });
    const provider = new openai_embedding_provider(config(), { fetch: fetcher });
    const vector = await provider.embed('hello');
    assert.equal(vector.length, 4);
    assert.equal(calls.length, 2);
    assert.equal(JSON.parse(String(calls[0].init.body)).dimensions, 4);
    assert.equal(JSON.parse(String(calls[1].init.body)).dimensions, undefined);
    assert.match(String(calls[0].init.headers && (calls[0].init.headers as Record<string, string>).authorization), /Bearer sk-test/);

    const missing = new openai_embedding_provider(config({ openai_api_key: undefined }), { fetch: fetcher });
    await assert.rejects(missing.embed('x'), /OPENAI_API_KEY/);
});

test('openai embed_many sorts by index and rejects count mismatches', async () => {
    const { fetcher } = fetch_stub(() => json_response({
        data: [
            { index: 1, embedding: [0, 1, 0, 0] },
            { index: 0, embedding: [1, 0, 0, 0] },
        ],
    }));
    const provider = new openai_embedding_provider(config(), { fetch: fetcher });
    const vectors = await provider.embed_many(['a', 'b']);
    assert.equal(vectors.length, 2);
    assert.ok(vectors[0][0] > 0.9);
    assert.deepEqual(await provider.embed_many([]), []);

    const short = fetch_stub(() => json_response({ data: [{ index: 0, embedding: [1, 0, 0, 0] }] }));
    const p2 = new openai_embedding_provider(config(), { fetch: short.fetcher });
    await assert.rejects(p2.embed_many(['a', 'b']), /returned 1 embeddings for 2 inputs/);
});

test('nvidia provider batches, validates indexes and dimensions, maps query purpose', async () => {
    const texts = Array.from({ length: 20 }, (_, i) => `t${i}`);
    const { fetcher, calls } = fetch_stub((call) => {
        const body = JSON.parse(String(call.init.body));
        return json_response({
            data: body.input.map((_: string, index: number) => ({ index, embedding: [1, 0, 0, 0] })),
        });
    });
    const provider = new nvidia_embedding_provider(config({ dimension: 4, nvidia_model: 'custom/model' }), { fetch: fetcher });
    const vectors = await provider.embed_many(texts.slice(0, 3), { purpose: 'query' });
    assert.equal(vectors.length, 3);
    assert.equal(calls.length, 1);
    const body = JSON.parse(String(calls[0].init.body));
    assert.equal(body.input_type, 'query');
    assert.equal(body.model, 'custom/model');

    const bad_index = fetch_stub(() => json_response({ data: [{ index: 5, embedding: new Array(4).fill(1) }] }));
    const p2 = new nvidia_embedding_provider(config({ dimension: 4, nvidia_model: 'custom/model' }), { fetch: bad_index.fetcher });
    await assert.rejects(p2.embed('x'), /invalid or duplicate embedding indexes/);

    const bad_dim = fetch_stub(() => json_response({ data: [{ index: 0, embedding: [1, 2] }] }));
    const p3 = new nvidia_embedding_provider(config({ dimension: 4, nvidia_model: 'custom/model' }), { fetch: bad_dim.fetcher });
    await assert.rejects(p3.embed('x'), /4 finite numeric embedding values/);

    const guarded = new nvidia_embedding_provider(config({ dimension: 4 }), { fetch: fetcher });
    await assert.rejects(guarded.embed('x'), /requires LONGMEMORY_EMBEDDING_DIMENSION=2048/);
    const no_key = new nvidia_embedding_provider(config({ nvidia_api_key: undefined, nvidia_model: 'custom/model' }), { fetch: fetcher });
    await assert.rejects(no_key.embed('x'), /NVIDIA_API_KEY/);
});

test('siray provider posts to its endpoint and requires a token', async () => {
    const { fetcher, calls } = fetch_stub(() => json_response({ data: [{ embedding: [1, 0, 0, 0] }] }));
    const provider = new siray_embedding_provider(config(), { fetch: fetcher });
    const vector = await provider.embed('hello');
    assert.equal(vector.length, 4);
    assert.match(calls[0].url, /siray\.test\/v1\/embeddings$/);
    const missing = new siray_embedding_provider(config({ siray_api_key: undefined }), { fetch: fetcher });
    await assert.rejects(missing.embed('x'), /SIRAY_API_TOKEN/);
});

test('gemini provider uses key param, task types, and batches contents', async () => {
    const { fetcher, calls } = fetch_stub(() => json_response({
        embeddings: [{ values: [1, 0, 0, 0] }, { values: [0, 1, 0, 0] }],
    }));
    const provider = new gemini_embedding_provider(config(), { fetch: fetcher });
    const vectors = await provider.embed_many(['a', 'b'], { purpose: 'query' });
    assert.equal(vectors.length, 2);
    assert.match(calls[0].url, /batchEmbedContents\?key=gm-test$/);
    const body = JSON.parse(String(calls[0].init.body));
    assert.equal(body.requests.length, 2);
    assert.equal(body.requests[0].taskType, 'RETRIEVAL_QUERY');
    assert.equal(body.requests[0].outputDimensionality, 4);

    const single = fetch_stub(() => json_response({ embedding: { values: [0, 0, 1, 0] } }));
    const p2 = new gemini_embedding_provider(config(), { fetch: single.fetcher });
    await p2.embed('doc');
    assert.match(single.calls[0].url, /embedContent\?key=gm-test$/);
    assert.equal(JSON.parse(String(single.calls[0].init.body)).taskType, 'RETRIEVAL_DOCUMENT');

    const missing = new gemini_embedding_provider(config({ gemini_api_key: undefined }), { fetch: fetcher });
    await assert.rejects(missing.embed('x'), /GEMINI_API_KEY/);
    const mismatch = fetch_stub(() => json_response({ embeddings: [{ values: [1, 0, 0, 0] }] }));
    const p3 = new gemini_embedding_provider(config(), { fetch: mismatch.fetcher });
    await assert.rejects(p3.embed_many(['a', 'b']), /returned 1 embeddings for 2 inputs/);
});

test('ollama provider prefers /api/embed and falls back to legacy /api/embeddings', async () => {
    const { fetcher, calls } = fetch_stub((call) => {
        if (call.url.endsWith('/api/embed')) return json_response({ error: 'old server' }, 404);
        return json_response({ embedding: [2, 0, 0, 0] });
    });
    const provider = new ollama_embedding_provider(config(), { fetch: fetcher });
    const vector = await provider.embed('hello');
    assert.equal(vector.length, 4);
    assert.equal(calls.length, 2);
    assert.ok(calls[1].url.endsWith('/api/embeddings'));

    const both_fail = fetch_stub(() => json_response({ error: 'down' }, 500));
    const p2 = new ollama_embedding_provider(config(), { fetch: both_fail.fetcher });
    await assert.rejects(p2.embed('x'), (error: unknown) => {
        assert.match((error as Error).message, /ollama \/api\/embed failed.*legacy \/api\/embeddings failed/s);
        assert.ok((error as Error).cause instanceof Error);
        assert.match(((error as Error).cause as Error).message, /500/);
        return true;
    });

    const good = fetch_stub(() => json_response({ embeddings: [[1, 0, 0, 0], [0, 1, 0, 0]] }));
    const p3 = new ollama_embedding_provider(config(), { fetch: good.fetcher });
    assert.equal((await p3.embed_many(['a', 'b'])).length, 2);
    const short = fetch_stub(() => json_response({ embeddings: [[1, 0, 0, 0]] }));
    const p4 = new ollama_embedding_provider(config(), { fetch: short.fetcher });
    await assert.rejects(p4.embed_many(['a', 'b']), /returned 1 embeddings for 2 inputs/);
});

test('local provider requires a url and accepts multiple payload shapes', async () => {
    const no_url = new local_http_embedding_provider(config({ local_url: undefined }), { fetch: fetch_stub(() => json_response({})).fetcher });
    await assert.rejects(no_url.embed('x'), /LONGMEMORY_LOCAL_EMBEDDING_URL/);

    for (const payload of [
        { data: [{ embedding: [1, 0, 0, 0] }] },
        { embedding: [1, 0, 0, 0] },
        { vector: [1, 0, 0, 0] },
    ]) {
        const { fetcher } = fetch_stub(() => json_response(payload));
        const provider = new local_http_embedding_provider(config(), { fetch: fetcher });
        assert.equal((await provider.embed('x')).length, 4);
    }
});

test('aws bedrock provider sends InvokeModel via injected client', async () => {
    const no_region = new aws_bedrock_embedding_provider(config({ aws_region: undefined }), {});
    await assert.rejects(no_region.embed('x'), /AWS_REGION/);

    const sent: any[] = [];
    const client = {
        send: async (command: any) => {
            sent.push(command);
            return { body: new TextEncoder().encode(JSON.stringify({ embedding: [1, 0, 0, 0] })) };
        },
    };
    const provider = new aws_bedrock_embedding_provider(config({ dimension: 300 }), { bedrock_client: client });
    const vector = await provider.embed('hello');
    assert.equal(vector.length, 300);
    const input = sent[0].input;
    assert.equal(input.modelId, 'amazon.titan-embed-text-v2:0');
    assert.equal(JSON.parse(input.body).dimensions, 512);
});

test('synthetic provider delegates to deterministic multilingual embeddings', async () => {
    const provider = new synthetic_embedding_provider(8);
    const a = await provider.embed('user prefers backend');
    const b = await provider.embed('user prefers backend');
    assert.deepEqual(a, b);
    assert.equal(a.length, 8);
    assert.equal((await provider.embed_many(['x', 'y'])).length, 2);
});

test('create_named_embedding_provider returns the right provider per name', () => {
    assert.ok(create_named_embedding_provider('openai', config()) instanceof openai_embedding_provider);
    assert.ok(create_named_embedding_provider('gemini', config()) instanceof gemini_embedding_provider);
    assert.ok(create_named_embedding_provider('nvidia', config()) instanceof nvidia_embedding_provider);
    assert.ok(create_named_embedding_provider('ollama', config()) instanceof ollama_embedding_provider);
    assert.ok(create_named_embedding_provider('aws', config()) instanceof aws_bedrock_embedding_provider);
    assert.ok(create_named_embedding_provider('local', config()) instanceof local_http_embedding_provider);
    assert.ok(create_named_embedding_provider('siray', config()) instanceof siray_embedding_provider);
    assert.ok(create_named_embedding_provider('synthetic', config()) instanceof synthetic_embedding_provider);
});

test('load_embedding_environment parses provider, tier, dimensions, and fallbacks', () => {
    assert.equal(load_embedding_environment({}), null);
    const env = {
        LONGMEMORY_EMBEDDING_PROVIDER: 'bedrock',
        LONGMEMORY_EMBEDDING_TIER: 'smart',
        LONGMEMORY_EMBEDDING_FALLBACK: 'none',
        OPENAI_API_KEY: 'sk',
    };
    const loaded = load_embedding_environment(env)!;
    assert.equal(loaded.provider, 'aws');
    assert.equal(loaded.tier, 'smart');
    assert.equal(loaded.dimension, 384);
    assert.deepEqual(loaded.fallback, []);
    assert.equal(loaded.openai_api_key, 'sk');

    const defaults = load_embedding_environment({ LONGMEMORY_EMBEDDING_PROVIDER: 'openai' })!;
    assert.equal(defaults.tier, 'deep');
    assert.equal(defaults.dimension, 1536);
    assert.deepEqual(defaults.fallback, ['synthetic']);
    assert.equal(defaults.openai_base_url, 'https://api.openai.com/v1');

    const nvidia = load_embedding_environment({ LONGMEMORY_EMBEDDING_PROVIDER: 'nvidia' })!;
    assert.equal(nvidia.dimension, 2048);

    const multi = load_embedding_environment({ LONGMEMORY_EMBEDDING_PROVIDER: 'openai', LONGMEMORY_EMBEDDING_FALLBACK: 'ollama, local' })!;
    assert.deepEqual(multi.fallback, ['ollama', 'local']);
});

test('load_embedding_environment rejects unknown providers, tiers, and bad numbers', () => {
    assert.throws(() => load_embedding_environment({ LONGMEMORY_EMBEDDING_PROVIDER: 'bogus' }), /unknown embedding provider/);
    assert.throws(() => load_embedding_environment({ LONGMEMORY_EMBEDDING_PROVIDER: 'openai', LONGMEMORY_EMBEDDING_TIER: 'bogus' }), /unknown embedding tier/);
    assert.throws(() => load_embedding_environment({ LONGMEMORY_EMBEDDING_PROVIDER: 'openai', LONGMEMORY_EMBEDDING_DIMENSION: 'abc' }), /must be a number/);
    assert.throws(() => load_embedding_environment({ LONGMEMORY_EMBEDDING_PROVIDER: 'openai', LONGMEMORY_EMBEDDING_DIMENSION: '-3' }), /must be a number/);
    assert.throws(() => load_embedding_environment({ LONGMEMORY_EMBEDDING_PROVIDER: 'openai', LONGMEMORY_EMBEDDING_FALLBACK: 'bogus' }), /unknown embedding provider/);
});
