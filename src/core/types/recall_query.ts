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
    /** Evaluation clock; defaults to the current time. Used for currency, decay, and gate checks. */
    now?: number;
    /**
     * As-of instant, mode-dependent: for strict/associative/world_grounded it is the
     * viewpoint freshness, decay, and gates evaluate against (world_grounded uses it
     * in place of `now`); for historical it is an alias for `valid_time` — when the
     * fact was true in the world. `valid_time` takes precedence over `at`.
     */
    at?: number;
    /** Bitemporal valid time: when the fact held in the world (historical mode). */
    valid_time?: number;
    /** Bitemporal recorded time: when the system learned the fact (historical mode). */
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
