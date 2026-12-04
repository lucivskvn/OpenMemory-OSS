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
 *  file  : src/core/embeddings/providers/local.ts
 *  usage : implements the LongMemory local http embedding provider
 */


import { json_at, normalize_embedding_vector } from '../utility.js';
import { remote_provider } from './shared.js';

export class local_http_embedding_provider extends remote_provider {
    readonly name = 'local';
    async embed(text: string): Promise<number[]> {
        if (!this.config.local_url) throw new Error('local embeddings require LONGMEMORY_LOCAL_EMBEDDING_URL or OM_LOCAL_MODEL_URL');
        const payload = await this.request(this.config.local_url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ input: text, model: this.config.local_model, dimensions: this.dimension }) });
        return normalize_embedding_vector(json_at(payload, 'data', 0, 'embedding') ?? payload.embedding ?? payload.vector, this.dimension);
    }
}
