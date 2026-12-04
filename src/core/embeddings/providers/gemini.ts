/*
*      __                      __  ___
*     / /   ____  ____  ____ _/  |/  /__  ____ ___  ____  _______  __
*    / /   / __ \/ __ \/ __ `/ /|_/ / _ \/ __ `__ \/ __ \/ ___/ / / /
*   / /___/ /_/ / / / / /_/ / /  / /  __/ / / / / / /_/ / /  / /_/ /
*  /_____/\____/_/ /_/\__, /_/  /_/\___/_/ /_/ /_/\____/_/   \__, /
*                     /____/                                 /____/
 *
 *  cavira oss (c) 2026  -  nullure (c) 2026
 *  ----------------------------------------------------------
 *  file  : src/core/embeddings/providers/gemini.ts
 *  usage : implements the LongMemory gemini embedding provider
 */


import type { embedding_context } from '../types.js';
import { json_at, normalize_embedding_vector } from '../utility.js';
import { remote_provider } from './shared.js';

export class gemini_embedding_provider extends remote_provider {
    readonly name = 'gemini';
    private static readonly batch_limit = 100;
    private quota_tail: Promise<void> = Promise.resolve();
    private input_times: number[] = [];

    private async reserve_inputs(count: number): Promise<void> {
        const limit = this.config.gemini_inputs_per_minute;
        if (limit <= 0) return;
        if (count > limit) throw new Error(`Gemini embedding batch of ${count} exceeds configured input limit ${limit}`);
        let release = () => { };
        const prior = this.quota_tail;
        this.quota_tail = new Promise<void>((resolve) => { release = resolve; });
        await prior;
        try {
            while (true) {
                const now = this.now();
                this.input_times = this.input_times.filter((at) => now - at < 60_000);
                if (this.input_times.length + count <= limit) {
                    for (let index = 0; index < count; index++) this.input_times.push(now);
                    return;
                }
                await this.sleep(Math.max(1, 60_001 - (now - this.input_times[0])));
            }
        } finally {
            release();
        }
    }

    private request_body(text: string, model: string, context: embedding_context): Record<string, unknown> {
        return {
            model: `models/${model}`,
            content: { parts: [{ text }] },
            taskType: context.purpose === 'query' ? 'RETRIEVAL_QUERY' : 'RETRIEVAL_DOCUMENT',
            outputDimensionality: this.dimension,
        };
    }

    private endpoint(model: string, method: string): string {
        if (!this.config.gemini_api_key) throw new Error('Gemini embeddings require GEMINI_API_KEY');
        return `${this.config.gemini_base_url.replace(/\/$/, '')}/models/${model}:${method}?key=${encodeURIComponent(this.config.gemini_api_key)}`;
    }

    async embed(text: string, context: embedding_context = {}): Promise<number[]> {
        const model = this.config.gemini_model.replace(/^models\//, '');
        await this.reserve_inputs(1);
        const payload = await this.request(this.endpoint(model, 'embedContent'), {
            method: 'POST', headers: { 'content-type': 'application/json' },
            body: JSON.stringify(this.request_body(text, model, context)),
        });
        return normalize_embedding_vector(json_at(payload, 'embedding', 'values'), this.dimension);
    }

    async embed_many(texts: string[], context: embedding_context = {}): Promise<number[][]> {
        if (!texts.length) return [];
        const model = this.config.gemini_model.replace(/^models\//, '');
        const vectors: number[][] = [];
        const batch_limit = Math.min(gemini_embedding_provider.batch_limit, this.config.gemini_inputs_per_minute || gemini_embedding_provider.batch_limit);
        for (let start = 0; start < texts.length; start += batch_limit) {
            const chunk = texts.slice(start, start + batch_limit);
            await this.reserve_inputs(chunk.length);
            const payload = await this.request(this.endpoint(model, 'batchEmbedContents'), {
                method: 'POST', headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ requests: chunk.map((text) => this.request_body(text, model, context)) }),
            });
            const embeddings = Array.isArray(payload.embeddings) ? payload.embeddings : [];
            if (embeddings.length !== chunk.length) throw new Error(`Gemini returned ${embeddings.length} embeddings for ${chunk.length} inputs`);
            for (const embedding of embeddings) vectors.push(normalize_embedding_vector(embedding?.values, this.dimension));
        }
        return vectors;
    }
}
