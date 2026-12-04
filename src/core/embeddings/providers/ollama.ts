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
 *  file  : src/core/embeddings/providers/ollama.ts
 *  usage : implements the LongMemory ollama embedding provider
 */


import { json_at, normalize_embedding_vector } from '../utility.js';
import { remote_provider } from './shared.js';

export class ollama_embedding_provider extends remote_provider {
    readonly name = 'ollama';
    async embed(text: string): Promise<number[]> {
        const base = this.config.ollama_url.replace(/\/$/, '');
        try {
            const payload = await this.request(`${base}/api/embed`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: this.config.ollama_model, input: text, truncate: true }) });
            return normalize_embedding_vector(json_at(payload, 'embeddings', 0), this.dimension);
        } catch (error) {
            let payload: Record<string, unknown>;
            try {
                payload = await this.request(`${base}/api/embeddings`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: this.config.ollama_model, prompt: text }) });
            } catch (fallback_error) {
                throw new Error(`ollama /api/embed failed: ${error instanceof Error ? error.message : String(error)}; legacy /api/embeddings failed: ${fallback_error instanceof Error ? fallback_error.message : String(fallback_error)}`, { cause: error });
            }
            if (!payload.embedding) throw error;
            return normalize_embedding_vector(payload.embedding, this.dimension);
        }
    }
    async embed_many(texts: string[]): Promise<number[][]> {
        if (!texts.length) return [];
        const payload = await this.request(`${this.config.ollama_url.replace(/\/$/, '')}/api/embed`, {
            method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: this.config.ollama_model, input: texts, truncate: true }),
        });
        const embeddings = Array.isArray(payload.embeddings) ? payload.embeddings : [];
        if (embeddings.length !== texts.length) throw new Error(`Ollama returned ${embeddings.length} embeddings for ${texts.length} inputs`);
        return embeddings.map((vector: unknown) => normalize_embedding_vector(vector, this.dimension));
    }
}
