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
 *  file  : src/core/embeddings/providers/nvidia.ts
 *  usage : implements the LongMemory nvidia embedding provider
 */


import type { embedding_context } from '../types.js';
import { normalize_embedding_vector } from '../utility.js';
import { remote_provider } from './shared.js';

export class nvidia_embedding_provider extends remote_provider {
    readonly name = 'nvidia';

    async embed(text: string, context: embedding_context = {}): Promise<number[]> {
        return (await this.embed_many([text], context))[0];
    }

    async embed_many(texts: string[], context: embedding_context = {}): Promise<number[][]> {
        if (!texts.length) return [];
        if (!this.config.nvidia_api_key) throw new Error('NVIDIA embeddings require NVIDIA_API_KEY');
        const model = this.config.nvidia_model ?? 'nvidia/nemotron-3-embed-1b';
        if (model === 'nvidia/nemotron-3-embed-1b' && this.dimension !== 2048) {
            throw new Error('nvidia/nemotron-3-embed-1b requires LONGMEMORY_EMBEDDING_DIMENSION=2048');
        }
        const url = `${(this.config.nvidia_base_url ?? 'https://integrate.api.nvidia.com/v1').replace(/\/+$/, '')}/embeddings`;
        const vectors: number[][] = [];
        for (let start = 0; start < texts.length; start += 16) {
            const input = texts.slice(start, start + 16);
            const payload = await this.request(url, {
                method: 'POST',
                headers: { 'content-type': 'application/json', authorization: `Bearer ${this.config.nvidia_api_key}` },
                body: JSON.stringify({ model, input, input_type: context.purpose === 'query' ? 'query' : 'passage', encoding_format: 'float', truncate: 'NONE' }),
            });
            const rows: Array<{ index?: unknown; embedding?: unknown }> = Array.isArray(payload?.data) ? payload.data : [];
            if (rows.length !== input.length) throw new Error(`NVIDIA returned ${rows.length} embeddings for ${input.length} inputs`);
            const ordered = new Array<number[]>(input.length);
            for (const row of rows) {
                const index = row?.index;
                if (typeof index !== 'number' || !Number.isInteger(index) || index < 0 || index >= input.length || ordered[index]) {
                    throw new Error('NVIDIA returned invalid or duplicate embedding indexes');
                }
                const vector = row.embedding;
                if (!Array.isArray(vector) || vector.length !== this.dimension || vector.some((value) => typeof value !== 'number' || !Number.isFinite(value))) {
                    throw new Error(`NVIDIA must return ${this.dimension} finite numeric embedding values per input`);
                }
                ordered[index] = normalize_embedding_vector(vector, this.dimension);
            }
            vectors.push(...ordered);
        }
        return vectors;
    }
}
