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
 *  file  : src/core/embeddings/providers.ts
 *  usage : implements the LongMemory providers component
 */


import type { configured_embedding_provider, embedding_provider_config, embedding_provider_dependencies, embedding_provider_name } from './types.js';
import { aws_bedrock_embedding_provider } from './providers/aws.js';
import { gemini_embedding_provider } from './providers/gemini.js';
import { local_http_embedding_provider } from './providers/local.js';
import { nvidia_embedding_provider } from './providers/nvidia.js';
import { ollama_embedding_provider } from './providers/ollama.js';
import { openai_embedding_provider } from './providers/openai.js';
import { siray_embedding_provider } from './providers/siray.js';
import { synthetic_embedding_provider } from './providers/synthetic.js';

export { aws_bedrock_embedding_provider } from './providers/aws.js';
export { gemini_embedding_provider } from './providers/gemini.js';
export { local_http_embedding_provider } from './providers/local.js';
export { nvidia_embedding_provider } from './providers/nvidia.js';
export { ollama_embedding_provider } from './providers/ollama.js';
export { openai_embedding_provider } from './providers/openai.js';
export { siray_embedding_provider } from './providers/siray.js';
export { synthetic_embedding_provider } from './providers/synthetic.js';

export function create_named_embedding_provider(name: embedding_provider_name, config: embedding_provider_config, dependencies: embedding_provider_dependencies = {}): configured_embedding_provider {
    if (name === 'openai') return new openai_embedding_provider(config, dependencies);
    if (name === 'gemini') return new gemini_embedding_provider(config, dependencies);
    if (name === 'nvidia') return new nvidia_embedding_provider(config, dependencies);
    if (name === 'ollama') return new ollama_embedding_provider(config, dependencies);
    if (name === 'aws') return new aws_bedrock_embedding_provider(config, dependencies);
    if (name === 'local') return new local_http_embedding_provider(config, dependencies);
    if (name === 'siray') return new siray_embedding_provider(config, dependencies);
    return new synthetic_embedding_provider(config.dimension);
}
