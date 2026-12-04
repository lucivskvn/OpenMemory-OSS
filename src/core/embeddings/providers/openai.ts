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
 *  file  : src/core/embeddings/providers/openai.ts
 *  usage : implements the LongMemory openai embedding provider
 */


import { json_at, normalize_embedding_vector } from '../utility.js';
import { remote_provider } from './shared.js';

export class openai_embedding_provider extends remote_provider {
    readonly name = 'openai';
    private use_dimensions = true;

    private async embedding_payload(input: string | string[]): Promise<Record<string, unknown>> {
        if (!this.config.openai_api_key) throw new Error('OpenAI embeddings require OPENAI_API_KEY');
        const url = `${this.config.openai_base_url.replace(/\/$/, '')}/embeddings`;
        const init = (dimensions: boolean): RequestInit => ({
            method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${this.config.openai_api_key}` },
            body: JSON.stringify({ input, model: this.config.openai_model, ...(dimensions ? { dimensions: this.dimension } : {}) }),
        });
        try { return await this.request(url, init(this.use_dimensions)); }
        catch (error) {
            if (!this.use_dimensions || !/400|dimension|unsupported|unknown/i.test(error instanceof Error ? error.message : String(error))) throw error;
            this.use_dimensions = false;
            return this.request(url, init(false));
        }
    }

    async embed(text: string): Promise<number[]> {
        const payload = await this.embedding_payload(text);
        return normalize_embedding_vector(json_at(payload, 'data', 0, 'embedding'), this.dimension);
    }

    async embed_many(texts: string[]): Promise<number[][]> {
        if (!texts.length) return [];
        const payload = await this.embedding_payload(texts);
        const rows = Array.isArray(payload.data) ? [...payload.data] : [];
        if (rows.length !== texts.length) throw new Error(`OpenAI returned ${rows.length} embeddings for ${texts.length} inputs`);
        rows.sort((left, right) => Number(left?.index ?? 0) - Number(right?.index ?? 0));
        return rows.map((row) => normalize_embedding_vector(row?.embedding, this.dimension));
    }
}
