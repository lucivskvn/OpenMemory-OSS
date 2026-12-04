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
 *  file  : src/core/recall/associative_types.ts
 *  usage : associative recall public types, weights, and policy builders
 */

import type { HydroEdge } from '../../types/hydro_edge.js';
import type { HydroNode } from '../../types/hydro_node.js';
import type { GateContext, RecallLabel } from '../../types/recall_mode.js';
import type { decay_policy } from '../../memory/decay_engine.js';
import type { ContextPacket } from '../output/context_builder.js';
import type { HopfieldResult } from './hopfield_recall.js';
import type { RecallDeps } from './recall_planner.js';

export type AssociativeQuery = {
    text: string;
    now: number;

    at?: number;
    world_id?: string;
    entity_names?: string[];
    vector?: number[] | null;
    k?: number;
    token_budget?: number;
    min_confidence?: number;
    permission_context?: GateContext['permission_context'];
};

export type AssociativeScoringWeights = {
    vector: number;
    lexical: number;
    entity: number;
    activation: number;
    spread: number;
    emotional: number;
    speaker: number;
    preference: number;

    status_penalty: number;
    fusion?: number;
    recency?: number;
    session?: number;
};

export const default_associative_weights: AssociativeScoringWeights = {
    vector: 0.28,
    lexical: 0.2,
    entity: 0.12,
    activation: 0.15,
    spread: 0.15,
    emotional: 0.1,
    speaker: 0.06,
    preference: 0.08,
    status_penalty: 0.2,
    fusion: 0,
    recency: 0,
    session: 0,
};

export type AssociativeDeps = RecallDeps & {

    edges?: readonly HydroEdge[];
    decay_policy?: Partial<decay_policy>;
};

// Ranking dilution and evidence dilution are independent field groups on this struct,
// not separate public modules (see .specs/specs/architecture-associative-recall.md).
export type associative_policy = {
    weights: AssociativeScoringWeights;
    flags: {
        matrix_retrieval: boolean;
        rm3: boolean;
        evidence_rerank: boolean;
        calendar_rerank: boolean;
        derivation_rerank: boolean;
        hopfield: boolean;
        session_coverage: boolean;
    };
    hopfield_beta: number;
    columns: {
        vector: number;
        lexical: number;
        activation: number;
        speaker: number;
        temporal: number;
        polarity: number;
        preference: number;
    };
    seeds: {
        quantile: number;
        max_seeds: number;
        max_density: number;
        legacy_threshold: number;
    };
    evidence: {
        coverage: number;
        phrase: number;
        attribution: number;
        assertion: number;
        excluded_only: number;
        derivation: number;
        calendar: number;
    };
    budgets: {
        rerank_depth: number;
        aggregate_rerank_depth: number;
        rm3_feedback_docs: number;
        rm3_feedback_terms: number;
        rm3_original_weight: number;
        evidence_selection_depth: number;
    };
    diversity_lambda: number;
};

export function default_associative_policy(): associative_policy {
    return {
        weights: { ...default_associative_weights },
        flags: {
            matrix_retrieval: true,
            rm3: false,
            evidence_rerank: true,
            calendar_rerank: true,
            derivation_rerank: true,
            hopfield: false,
            session_coverage: false,
        },
        hopfield_beta: 8,
        columns: {
            vector: 0.28,
            lexical: 0.2,
            activation: 0.15,
            speaker: 0.06,
            temporal: 0,
            polarity: 0.18,
            preference: 0.08,
        },
        seeds: {
            quantile: 0.9,
            max_seeds: 32,
            max_density: 0.15,
            legacy_threshold: 0.05,
        },
        evidence: {
            coverage: 0.18,
            phrase: 0.12,
            attribution: 0.24,
            assertion: 0.06,
            excluded_only: 0.16,
            derivation: 0.12,
            calendar: 0.2,
        },
        budgets: {
            rerank_depth: 50,
            aggregate_rerank_depth: 200,
            rm3_feedback_docs: 10,
            rm3_feedback_terms: 12,
            rm3_original_weight: 0.6,
            evidence_selection_depth: 64,
        },
        diversity_lambda: 0.85,
    };
}

// env flags and memory_config.associative_policy are adapters of this struct; live env
// edits never reach an already-open create_memory instance.
export function associative_policy_from_env(
    env: NodeJS.ProcessEnv = process.env,
    overrides?: Partial<associative_policy>,
): associative_policy {
    const policy = default_associative_policy();
    policy.flags.matrix_retrieval = env.OM_MATRIX_RETRIEVAL !== '0';
    policy.flags.rm3 = env.OM_RM3 === '1';
    policy.flags.evidence_rerank = env.LONGMEMORY_EVIDENCE_RERANK !== '0';
    policy.flags.calendar_rerank = env.LONGMEMORY_CALENDAR_RERANK !== '0';
    policy.flags.derivation_rerank = env.LONGMEMORY_DERIVATION_RERANK !== '0';
    policy.flags.session_coverage = env.LONGMEMORY_SESSION_COVERAGE === '1';
    return {
        ...policy,
        ...overrides,
        weights: { ...policy.weights, ...overrides?.weights },
        flags: { ...policy.flags, ...overrides?.flags },
        columns: { ...policy.columns, ...overrides?.columns },
        seeds: { ...policy.seeds, ...overrides?.seeds },
        evidence: { ...policy.evidence, ...overrides?.evidence },
        budgets: { ...policy.budgets, ...overrides?.budgets },
    };
}

export type AssociativeBreakdown = {
    vector: number;
    lexical: number;
    entity: number;
    activation: number;
    spread: number;
    emotional: number;
    speaker: number;
    preference: number;
    fusion: number;
    recency: number;
    session: number;
    status_penalty: number;
    matrix: number;
    polarity: number;
    entity_gate: number;
    graph_gain: number;
    evidence_adjustment?: number;
    calendar_adjustment?: number;
    score: number;
};

export type AssociativeItem = {
    node: HydroNode;
    score: number;

    label: RecallLabel;
    breakdown: AssociativeBreakdown;
};

export type AssociativeCandidateTrace = {
    id: string;
    admitted: boolean;
    label: RecallLabel;
    score: number | null;
    included: boolean;
    reasons: string[];
};

export type AssociativeTrace = {
    query: string;
    now: number;
    intent: { terms: string[]; entity_names: string[] };
    resolved_entities: string[];
    selected_worlds: string[] | null;
    retrieved: number;
    admitted: number;
    rejected: number;
    spread: { hops: number; visited: number; seeds: number; seed_density: number; entropy: number; peak: number; bypassed: boolean };
    matrix: { enabled: boolean; features: string[]; regularization: number; temperature: number; seed_threshold: number };
    candidates: AssociativeCandidateTrace[];
    context_tokens: number;
    budget: number;
    cold_scans: number;
    evidence_rerank?: { enabled: boolean; candidates: number; subject: string | null; aggregate: boolean };
};

export type AssociativeRecallResult = {
    kind: 'associative';
    items: AssociativeItem[];
    context: ContextPacket;
    trace: AssociativeTrace;
    hopfield: HopfieldResult | null;
};
