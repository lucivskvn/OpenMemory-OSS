/*
*      __                      __  ___
*     / /   ____  ____  ____ _/  |/  /__  ____ ___  ____  _______  __
*    / /   / __ `/ __ `/ __ `/ /|_/ / _ \/ __ `__ \/ __ \/ ___/ / / /
*   / /___/ /_/ / / / / /_/ / /  / /  __/ / / / / / /_/ / /  / /_/ /
*  /_____/\____/_/ /_/\__, /_/  /_/\___/_/ /_/ /_/ /____/_/   \__, /
*                     /____/                                 /____/
 *
 *  cavira oss (c) 2026  -  nullure (c) 2026
 *  ----------------------------------------------------------
 *  file  : src/server/types.ts
 *  usage : implements the LongMemory server types component
 */

import type { IncomingMessage } from 'node:http';
import type { long_memory } from '../core/create_memory.js';
import type { catalog_identity, space_catalog } from '../control/space_catalog.js';
import type { mcp_runtime } from '../mcp/runtime.js';
import type { server_config } from './config.js';
import type { local_runtime_metrics } from './middleware/telemetry.js';

export type route_context = {
    memory: long_memory;
    config: server_config;
    request: IncomingMessage;
    params: Record<string, string>;
    query: URLSearchParams;
    body: unknown;
    metrics: local_runtime_metrics;
    identity: catalog_identity;
    catalog: space_catalog;
    runtime: mcp_runtime;
    space_explicit: boolean;
    header_space: string | null;
};

export type route_result = { status?: number; data: unknown };
export type route_handler = (context: route_context) => Promise<route_result>;
