/*
*      __                      __  ___
*     / /   ____  ____  ____ _/  |/  /__  ____ ___  ____  _______  __
*    / /   / __ `/ __ `/ __ `/ /|_/ / _ \/ __ `__ \/ __ \/ ___/ / / /
*   / /___/ /_/ / / / / /_/ / /  / /  __/ / / / / / /_/ / /  / /_/ /
*  /_____/\____/_/ /_/\__, /_/  /_/\___/_/ /_/ /_/ /____/_/   \__, /
                     /____/                                 /____/
*
*  cavira oss (c) 2026  -  nullure (c) 2026
*  ----------------------------------------------------------
*  file  : src/core/types/recall_query.ts
*  usage : implements the LongMemory recall query component
*/


import type { GateContext, RecallMode } from './recall_mode.js';

export type public_recall_query = {
    text: string;
    mode?: RecallMode;
    now?: number;
    at?: number;
    valid_time?: number;
    recorded_time?: number;
    world_id?: string;
    entity_names?: string[];
    vector?: number[] | null;
    k?: number;
    token_budget?: number;
    min_confidence?: number;
    min_freshness?: number;
    min_source_reliability?: number;
    grounding_threshold?: number;
    permission_context?: GateContext['permission_context'];
};
