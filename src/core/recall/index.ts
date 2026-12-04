/*
*      __                      __  ___
*     / /   ____  ____  ____ _/  |/  /__  ____ ___  ____  _______  __
*    / /   / __ \/ __ \/ __ `/ /|_/ / _ \/ __ `__ \/ __ \/ ___/ / / /
*   / /___/ /_/ / / / / /_/ / /  / /  __/ / / / / / /_/ / /  / /_/ /
*  /_____/\____/_/ /_/\__, /_/  /_/\___/_/ /_/ /_/\____/_/   \__, /
                     /____/                                 /____/
 *
 *  cavira oss (c) 2026  -  nullure (c) 2026
 *  ----------------------------------------------------------
 *  file  : src/core/recall/index.ts
 *  usage : implements the LongMemory index component
 */


export * from './mode_gates.js';
export * from './contract_gate.js';
export * from './candidate_selection.js';
export * from './scoring.js';
export * from './evidence.js';
export * from './context_builder.js';
export * from './recall_planner.js';
export * from './explain_trace.js';
export * from './strict_recall.js';
export * from './timeline_builder.js';
export * from './historical_recall.js';
export * from './grounding_trace.js';
export * from './grounded_recall.js';
export * from './associative_recall.js';

import type { StrictRecallResult } from './strict_recall.js';
import type { HistoricalRecallResult } from './historical_recall.js';
import type { AssociativeRecallResult } from './associative_recall.js';
import type { GroundedRecallResult } from './grounded_recall.js';

export type recall_union = StrictRecallResult | HistoricalRecallResult | AssociativeRecallResult | GroundedRecallResult;

// Correlates the recall result shape with the requested mode so typed callers get
// the concrete result for the mode they pass instead of the full union.
export type recall_result_for_mode<mode> = mode extends 'historical' ? HistoricalRecallResult
    : mode extends 'world_grounded' ? GroundedRecallResult
    : mode extends 'associative' ? AssociativeRecallResult
    : StrictRecallResult;

export type recall_result_for_query<query> = query extends { mode?: infer mode } ? recall_result_for_mode<mode> : StrictRecallResult;
