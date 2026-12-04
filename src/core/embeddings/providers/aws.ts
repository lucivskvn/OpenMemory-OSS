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
 *  file  : src/core/embeddings/providers/aws.ts
 *  usage : implements the LongMemory aws bedrock embedding provider
 */


import type { configured_embedding_provider, embedding_provider_config, embedding_provider_dependencies } from '../types.js';
import { json_at, normalize_embedding_vector } from '../utility.js';

export class aws_bedrock_embedding_provider implements configured_embedding_provider {
    readonly name = 'aws';
    readonly dimension: number;
    private readonly client?: embedding_provider_dependencies['bedrock_client'];
    constructor(private readonly config: embedding_provider_config, dependencies: embedding_provider_dependencies) {
        this.dimension = config.dimension;
        this.client = dependencies.bedrock_client;
    }
    async embed(text: string): Promise<number[]> {
        if (!this.config.aws_region) throw new Error('AWS Bedrock embeddings require AWS_REGION');
        const supported_dimension = [256, 512, 1024].find((value) => value >= this.dimension) ?? 1024;
        const input = { modelId: this.config.aws_model, contentType: 'application/json', accept: 'application/json', body: JSON.stringify({ inputText: text, dimensions: supported_dimension, normalize: true }) };
        let response: { body: Uint8Array };
        if (this.client) response = await this.client.send({ input });
        else {
            const { BedrockRuntimeClient, InvokeModelCommand } = await import('@aws-sdk/client-bedrock-runtime');
            response = await new BedrockRuntimeClient({ region: this.config.aws_region }).send(new InvokeModelCommand(input));
        }
        let payload: unknown;
        try {
            payload = JSON.parse(new TextDecoder().decode(response.body));
        } catch {
            throw new Error('AWS Bedrock returned a malformed response body');
        }
        return normalize_embedding_vector(json_at(payload, 'embedding'), this.dimension);
    }
}
