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
 *  file  : src/core/embeddings/providers/shared.ts
 *  usage : implements the LongMemory shared provider base component
 */


import type { configured_embedding_provider, embedding_context, embedding_provider_config, embedding_provider_dependencies } from '../types.js';
import { request_json } from '../utility.js';

export abstract class remote_provider implements configured_embedding_provider {
    abstract readonly name: string;
    readonly dimension: number;
    protected readonly fetcher: typeof fetch;
    protected readonly now: () => number;
    protected readonly sleep: (ms: number) => Promise<void>;
    constructor(protected readonly config: embedding_provider_config, dependencies: embedding_provider_dependencies) {
        this.dimension = config.dimension;
        this.fetcher = dependencies.fetch ?? fetch;
        this.now = dependencies.now ?? Date.now;
        this.sleep = dependencies.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    }
    abstract embed(text: string, context?: embedding_context): Promise<number[]>;
    protected request(url: string, init: RequestInit): Promise<Record<string, unknown>> {
        return request_json(this.fetcher, url, init, this.config);
    }
}
