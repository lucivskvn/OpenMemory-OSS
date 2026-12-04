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
 *  file  : src/core/embeddings/providers/siray.ts
 *  usage : implements the LongMemory siray embedding provider
 */


import { json_at, normalize_embedding_vector } from '../utility.js';
import { remote_provider } from './shared.js';

export class siray_embedding_provider extends remote_provider {
    readonly name = 'siray';
    async embed(text: string): Promise<number[]> {
        if (!this.config.siray_api_key) throw new Error('Siray embeddings require SIRAY_API_TOKEN');
        const payload = await this.request(`${this.config.siray_base_url.replace(/\/$/, '')}/embeddings`, {
            method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${this.config.siray_api_key}` },
            body: JSON.stringify({ input: text, model: this.config.siray_model }),
        });
        return normalize_embedding_vector(json_at(payload, 'data', 0, 'embedding'), this.dimension);
    }
}
