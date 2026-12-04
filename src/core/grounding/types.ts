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
*  file  : src/core/grounding/types.ts
*  usage : implements the LongMemory types component
*/


export type GroundingSourceKind =
    | 'tool'
    | 'api'
    | 'document'
    | 'database'
    | 'sensor'
    | 'worlddb'
    | 'manual';

export type GroundingSource = {
    id: string;
    kind: GroundingSourceKind;
    
    reliability: number;
};


export type GroundedFact = {
    ref: string;
    statement: string;
    vector: number[] | null;
    source: GroundingSource;
    observed_at: number;
    valid_from: number;
    valid_to: number | null;
    observation_count: number;
    metadata: Record<string, unknown>;
};

export type GroundedFactInput = {
    statement: string;
    source: GroundingSource;
    vector?: number[] | null;
    observed_at?: number;
    valid_from?: number;
    valid_to?: number | null;
    observation_count?: number;
    metadata?: Record<string, unknown>;
    ref?: string;
};
