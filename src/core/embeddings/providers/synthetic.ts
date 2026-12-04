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
 *  file  : src/core/embeddings/providers/synthetic.ts
 *  usage : implements the LongMemory synthetic embedding provider
 */


import { deterministic_multilingual_embeddings } from '../../i18n/multilingual_embeddings.js';
import type { configured_embedding_provider, embedding_context } from '../types.js';

export class synthetic_embedding_provider implements configured_embedding_provider {
    readonly name = 'synthetic';
    private readonly deterministic: deterministic_multilingual_embeddings;
    constructor(readonly dimension: number) { this.deterministic = new deterministic_multilingual_embeddings(dimension); }
    async embed(text: string, _context?: embedding_context): Promise<number[]> { return this.deterministic.embed(text); }
    async embed_many(texts: string[], context?: embedding_context): Promise<number[][]> { return Promise.all(texts.map((text) => this.embed(text, context))); }
}
