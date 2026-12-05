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
 *  file  : src/core/recall/associative_recall.ts
 *  usage : implements the LongMemory associative recall component
 */

export * from './associative_types.js';

import type { GateContext } from '../../types/recall_mode.js';
import { default_gate_thresholds } from '../../types/recall_mode.js';
import type { HydroNode } from '../../types/hydro_node.js';
import {
    legacy_spread_activation,
    spread_activation,
    type SpreadResult,
} from '../scoring/activation_spread.js';
import { build_context_packet, count_tokens, type ContextPacket } from '../output/context_builder.js';
import { memory_evidence_text } from '../scoring/evidence.js';
import { select_evidence_set } from '../scoring/evidence_selection.js';
import { hopfield_recall, type HopfieldMemory, type HopfieldResult } from './hopfield_recall.js';
import { gate_associative_recall } from './mode_gates.js';
import { plan_strict_recall, type RecallQuery } from './recall_planner.js';
import { recall_document, recall_tokens, recall_vector } from '../output/recall_text.js';
import { select_diverse_head } from '../scoring/fusion.js';
import {
    aggregate_query_re,
    conversation_bundles,
    conversation_of,
    compute_associative_channels,
    exception_query_re,
    memory_similarity,
    promote_current_items,
    score_associative_item,
    type associative_channel_result,
    type associative_channel_scores,
    type associative_item_score_context,
} from './associative_channels.js';
import {
    prepare_rerank_query, rerank_features, rerank_score, type RerankWeights,
    prepare_evidence_query, evidence_support, evidence_adjustment, type EvidenceWeights,
    type evidence_query, type calendar_window,
    order_evidence, query_calendar_window, calendar_relevance,
} from '../scoring/rerank.js';
import {
    default_associative_policy,
    type associative_policy,
    type AssociativeCandidateTrace,
    type AssociativeDeps,
    type AssociativeItem,
    type AssociativeQuery,
    type AssociativeRecallResult,
    type AssociativeTrace,
} from './associative_types.js';

type associative_ranking_input = {
    admitted: readonly HydroNode[];
    limit: number | null;
    candidate_limit: number | null;
    channels: associative_channel_scores;
    score_context: Omit<associative_item_score_context, 'calendar_adjustment'>;
    calendar: calendar_window | null;
    calendar_weight: number;
};

// Steps 1-7: combine every signal per admitted node into a bounded top-K ranking.
function rank_associative_candidates(input: associative_ranking_input): AssociativeItem[] {
    const { admitted, limit, candidate_limit, channels, score_context, calendar, calendar_weight } = input;
    const ranked_entries: Array<{ item: AssociativeItem; order: number }> = [];
    for (let node_index = 0; node_index < admitted.length; node_index++) {
        const node = admitted[node_index];
        if (limit === 0) continue;
        const scored = score_associative_item(node, node_index, channels, {
            ...score_context,
            calendar_adjustment: calendar_weight * calendar_relevance(calendar, node),
        });
        const score = scored.score;
        const last = ranked_entries.at(-1);
        if (candidate_limit !== null && ranked_entries.length >= candidate_limit && last && score <= last.item.score) continue;
        const item: AssociativeItem = {
            node,
            score,
            label: scored.label,
            breakdown: { ...scored.breakdown, score },
        };
        if (candidate_limit === null) {
            ranked_entries.push({ item, order: node_index });
            continue;
        }
        let low = 0;
        let high = ranked_entries.length;
        while (low < high) {
            const middle = (low + high) >>> 1;
            const current = ranked_entries[middle];
            if (score > current.item.score || (score === current.item.score && node_index < current.order)) high = middle;
            else low = middle + 1;
        }
        ranked_entries.splice(low, 0, { item, order: node_index });
        if (ranked_entries.length > candidate_limit) ranked_entries.pop();
    }

    if (limit === null) ranked_entries.sort((left, right) => right.item.score - left.item.score || left.order - right.order);
    return ranked_entries.map((entry) => entry.item);
}

type associative_rerank_input = {
    ranked: AssociativeItem[];
    rerank_query: ReturnType<typeof prepare_rerank_query>;
    rerank_depth: number;
    evidence_query: evidence_query | null;
    evidence_weights: EvidenceWeights;
    rerank_weights: RerankWeights;
    derivation_rerank: boolean;
};

// Rerank head + evidence adjustment; mutates scores and reorders the head in place.
function apply_associative_rerank(input: associative_rerank_input): void {
    const { ranked, rerank_query, rerank_depth, evidence_query, evidence_weights, rerank_weights, derivation_rerank } = input;
    if (rerank_query.terms.length === 0 || ranked.length <= 1) return;
    const head = ranked.slice(0, Math.min(rerank_depth, ranked.length));
    let strongest: AssociativeItem | undefined;
    let strongest_score = -Infinity;
    for (const item of head) {
        const features = rerank_features(rerank_query.terms, rerank_query.pairs, recall_document(item.node));
        item.score = rerank_score(item.score, features, rerank_weights);
        if (item.score > strongest_score) { strongest = item; strongest_score = item.score; }
        if (evidence_query) {
            const adjustment = evidence_adjustment(evidence_support(evidence_query, item.node, derivation_rerank), evidence_weights);
            item.score += adjustment;
            item.breakdown.evidence_adjustment = adjustment;
        }
        item.breakdown.score = item.score;
    }
    const counterevidence = evidence_query?.subject && evidence_query.subject !== 'user' && strongest
        && evidence_support(evidence_query, strongest.node).attribution < 0 ? strongest : undefined;
    const ordered = evidence_query ? order_evidence(head, evidence_query, counterevidence) : head.sort((left, right) => right.score - left.score);
    for (let index = 0; index < ordered.length; index++) ranked[index] = ordered[index];
}

type associative_diverse_input = {
    ranked: AssociativeItem[];
    limit: number | null;
    rerank_depth: number;
    policy: associative_policy;
    exception_query: boolean;
    aggregate_query: boolean;
    evidence_query: evidence_query | null;
    calendar: calendar_window | null;
    query_text: string;
    token_budget: number | undefined;
    intent_terms: readonly string[];
};

// Diversity/evidence-set selection over the reranked head; returns the final ordering.
function select_associative_diverse(input: associative_diverse_input): AssociativeItem[] {
    const { ranked, limit, rerank_depth, policy, exception_query, aggregate_query, evidence_query, calendar, query_text, token_budget, intent_terms } = input;
    if (policy.flags.matrix_retrieval && (exception_query || aggregate_query)) {
        const depth = Math.min(policy.budgets.evidence_selection_depth, ranked.length);
        const head = ranked.slice(0, depth);
        const selected = select_evidence_set(head, {
            limit: aggregate_query ? Math.min(limit ?? head.length, head.length) : head.length,
            token_budget: token_budget ?? Number.POSITIVE_INFINITY,
            query_terms: recall_tokens(query_text),
            exception_query,
            terms: (item) => new Set([...recall_document(item.node).frequencies.keys(), ...recall_document(item.node).speaker_terms]),
            similarity: (left, right) => memory_similarity(left.node, right.node),
            token_cost: (item) => count_tokens(memory_evidence_text(item.node, { query_terms: intent_terms })),
            polarity: (item) => item.breakdown.polarity,
            relevance: (item) => item.score,
            group: aggregate_query ? (item) => conversation_of(item.node) || null : undefined,
        });
        const selected_ids = new Set(selected.map((item) => item.node.id));
        return [...selected, ...head.filter((item) => !selected_ids.has(item.node.id)), ...ranked.slice(depth)];
    }
    if (evidence_query?.aggregate || calendar !== null) return ranked;
    return select_diverse_head(ranked, rerank_depth, {
        lambda: policy.diversity_lambda,
        similarity: (left, right) => memory_similarity(left.node, right.node),
    });
}

type current_recall_state = {
    active: boolean;
    predecessors: Map<string, string[]>;
    terms: Set<string>;
};

// "now/current/latest" phrasing without historical qualifiers marks a current-state query;
// supersedes edges then map each predecessor to its replacements for promotion.
function current_recall_state(query: RecallQuery, intent_terms: readonly string[], edges: AssociativeDeps['edges']): current_recall_state {
    const active = /\b(?:now|currently|current|latest)\b/i.test(query.text)
        && !/\b(?:before|previously|formerly|historical|history|then|changed|evolved)\b/i.test(query.text)
        && (query.at === undefined || query.at >= query.now);
    const predecessors = new Map<string, string[]>();
    if (active) {
        for (const edge of edges ?? []) {
            if (edge.type !== 'supersedes') continue;
            predecessors.set(edge.from, [...(predecessors.get(edge.from) ?? []), edge.to]);
        }
    }
    return { active, predecessors, terms: new Set(intent_terms) };
}

function associative_hopfield(policy: associative_policy, query_vector: number[] | null, admitted: readonly HydroNode[]): HopfieldResult | null {
    if (!policy.flags.hopfield || !query_vector) return null;
    const memories: HopfieldMemory[] = admitted
        .filter((node) => node.vectors.semantic && node.vectors.semantic.length === query_vector.length)
        .map((node) => ({ id: node.id, key: node.vectors.semantic!, value: node.vectors.semantic! }));
    return hopfield_recall(query_vector, memories, policy.hopfield_beta);
}

type associative_trace_input = {
    query: AssociativeQuery;
    plan: ReturnType<typeof plan_strict_recall>;
    retrieved_count: number;
    admitted_count: number;
    spread: SpreadResult;
    spread_enabled: boolean;
    seed_count: number;
    matrix_query: boolean;
    matrix: associative_channel_result['matrix'];
    sparse_threshold: number;
    matrix_retrieval: boolean;
    seed_legacy_threshold: number;
    candidates: AssociativeCandidateTrace[];
    context: ContextPacket;
    cold_scans: number;
    evidence_enabled: boolean;
    rerank_term_count: number;
    ranked_candidate_count: number;
    rerank_depth: number;
    evidence_query: evidence_query | null;
};

function build_associative_trace(input: associative_trace_input): AssociativeTrace {
    const { query, plan, retrieved_count, admitted_count, spread, spread_enabled, seed_count, matrix_query, matrix, sparse_threshold, matrix_retrieval, seed_legacy_threshold, candidates, context, cold_scans, evidence_enabled, rerank_term_count, ranked_candidate_count, rerank_depth, evidence_query } = input;
    return {
        query: query.text,
        now: query.now,
        intent: plan.intent,
        resolved_entities: plan.resolved_entities,
        selected_worlds: plan.world_ids,
        retrieved: retrieved_count,
        admitted: admitted_count,
        rejected: retrieved_count - admitted_count,
        spread: {
            hops: spread.hops,
            visited: spread_enabled ? spread.visited.length : seed_count,
            seeds: seed_count,
            seed_density: admitted_count > 0 ? seed_count / admitted_count : 0,
            entropy: spread.entropy,
            peak: spread.peak,
            bypassed: spread.bypassed,
        },
        matrix: {
            enabled: matrix_query,
            features: matrix.active_features,
            regularization: matrix.regularization,
            temperature: matrix.temperature,
            seed_threshold: matrix_retrieval ? sparse_threshold : seed_legacy_threshold,
        },
        candidates,
        context_tokens: context.tokens_used,
        budget: context.budget,
        cold_scans,
        evidence_rerank: {
            enabled: evidence_enabled,
            candidates: rerank_term_count > 0 && ranked_candidate_count > 1 ? Math.min(rerank_depth, ranked_candidate_count) : 0,
            subject: evidence_query?.subject ?? null,
            aggregate: evidence_query?.aggregate ?? false,
        },
    };
}

export function associative_recall(
    query: AssociativeQuery,
    deps: AssociativeDeps,
    policy: associative_policy = default_associative_policy(),
): AssociativeRecallResult {
    const at = query.at ?? query.now;
    const weights = policy.weights;
    const min_confidence =
        query.min_confidence ?? default_gate_thresholds.min_confidence;
    const first_person_query = /\b(?:i|me|my|mine)\b/i.test(query.text);
    const emotional_query = /\b(?:feel|feeling|felt|emotion|emotional|happy|sad|afraid|anxious|angry|love|hate|mood)\b/i.test(query.text);
    const recommendation_query = /\b(?:recommend|recommendation|suggest|suggestion|personalize|tailor)\b/i.test(query.text);
    const exception_query = exception_query_re.test(query.text);


    const plan_query: RecallQuery = {
        text: query.text,
        now: query.now,
        at,
        world_id: query.world_id,
        entity_names: query.entity_names,
        vector: query.vector,
    };
    const plan = plan_strict_recall(plan_query, deps);
    const query_vector = query.vector ?? deps.embed_query?.(query.text) ?? null;

    const retrieved = deps.index.active_nodes(plan.world_ids);



    const admitted: HydroNode[] = [];
    const candidates: AssociativeCandidateTrace[] = [];
    for (const node of retrieved) {
        const gate_ctx: GateContext = { now: at, thresholds: { min_confidence: min_confidence }, permission_context: query.permission_context };
        const gate = gate_associative_recall(node, gate_ctx);
        if (gate.allowed) {
            admitted.push(node);
        } else {
            candidates.push({
                id: node.id,
                admitted: false,
                label: gate.label,
                score: null,
                included: false,
                reasons: gate.reasons,
            });
        }
    }


    // Exact duplicate assertions (same content re-ingested into the same world) are
    // independent nodes that would otherwise consume multiple k-slots and token budget
    // with byte-identical evidence. Retrieval order is not guaranteed newest-first, so
    // the representative is chosen by recorded_at rather than position. The dedup key is
    // the canonical text plus speaker attribution — not content_hash, whose policy mixes
    // in temporal fields, so each re-ingest of the same text hashes differently and would
    // never collapse. Speaker stays in the key because the same sentence asserted by the
    // user and by the assistant are distinct memories with different trust implications.
    const deduped = new Map<string, HydroNode>();
    let duplicates = 0;
    for (const node of admitted) {
        const speaker = (node.metadata.speaker ?? node.metadata.role ?? '') as string;
        const key = `${node.world.world_id}:${speaker}:${node.content.canonical}`;
        const prior = deduped.get(key);
        if (prior) {
            duplicates++;
            if (node.temporal.recorded_at > prior.temporal.recorded_at) deduped.set(key, node);
        } else {
            deduped.set(key, node);
        }
    }
    const deduped_admitted = duplicates ? [...deduped.values()] : admitted;

    // computed early (not just at rerank time) so aggregate/list queries can widen the
    // candidate window before the initial top-K cut discards distinct-but-lower-scoring facts.
    const evidence_enabled = policy.flags.evidence_rerank;
    const evidence_query = evidence_enabled ? prepare_evidence_query(query.text, deduped_admitted) : null;
    const rerank_depth = evidence_query?.aggregate ? Math.max(policy.budgets.rerank_depth, policy.budgets.aggregate_rerank_depth) : policy.budgets.rerank_depth;

    const prepared_query = recall_vector(query_vector);
    const channel_result = compute_associative_channels({
        admitted: deduped_admitted,
        query_terms: plan.intent.terms,
        query_text: query.text,
        query_vector: prepared_query,
        resolved_entities: plan.resolved_entities,
        temporal: plan.intent.temporal,
        at,
        policy,
        contradiction_pressure_of: deps.contradiction_pressure_of,
        decay_policy: deps.decay_policy,
        first_person_query,
        emotional_query,
        recommendation_query,
        exception_query,
    });
    const { channels, session: session_scores, seeds } = channel_result;
    const seed_count = seeds.size;

    // Step 5: controlled, bounded spreading activation over the graph.
    const spread_enabled = Boolean(deps.edges?.length);
    const matrix_query = policy.flags.matrix_retrieval && exception_query;
    const spread: SpreadResult =
        spread_enabled && seeds.size > 0
            ? matrix_query
                ? spread_activation(seeds, deps.edges!)
                : legacy_spread_activation(seeds, deps.edges!)
            : { activation: new Map(), hops: 2, visited: [], frontier_by_hop: [[]], entropy: 0, peak: 0, bypassed: false };

    // Steps 1-7: combine every signal per admitted node.
    const limit = query.k == null ? null : Math.max(0, query.k);
    const rerank_query = prepare_rerank_query(recall_tokens(query.text));
    const calendar = policy.flags.calendar_rerank ? query_calendar_window(query.text) : null;
    const candidate_limit = limit === null || limit === 0 || rerank_query.terms.length === 0
        ? limit : Math.max(limit, rerank_depth);
    const fusion_weight = weights.fusion ?? 0;
    const recency_weight = plan.intent.temporal ? weights.recency ?? 0 : 0;
    const session_weight = weights.session ?? 0;
    const item_score_context = {
        weights,
        fusion_weight,
        recency_weight,
        session_weight,
        matrix_query,
        exception_query,
        seeds,
        spread_activation: spread.activation,
        session_scores,
        calendar_adjustment: 0,
        status_penalty_weight: weights.status_penalty,
        min_confidence,
    };
    const ranked = rank_associative_candidates({
        admitted: deduped_admitted,
        limit,
        candidate_limit,
        channels,
        score_context: item_score_context,
        calendar,
        calendar_weight: policy.evidence.calendar,
    });

    apply_associative_rerank({
        ranked,
        rerank_query,
        rerank_depth,
        evidence_query,
        evidence_weights: {
            attribution: policy.evidence.attribution,
            assertion: policy.evidence.assertion,
            excluded_only: policy.evidence.excluded_only,
            derivation: policy.evidence.derivation,
        },
        rerank_weights: { coverage: policy.evidence.coverage, phrase: policy.evidence.phrase },
        derivation_rerank: policy.flags.derivation_rerank,
    });
    const ranked_candidate_count = ranked.length;
    const current = current_recall_state(query, plan.intent.terms, deps.edges);
    if (current.active) promote_current_items(ranked, current.predecessors, current.terms);
    const aggregate_query = policy.flags.session_coverage && aggregate_query_re.test(query.text);
    if (limit !== null && !aggregate_query) ranked.splice(limit);

    const diverse = select_associative_diverse({
        ranked,
        limit,
        rerank_depth,
        policy,
        exception_query,
        aggregate_query,
        evidence_query,
        calendar,
        query_text: query.text,
        token_budget: query.token_budget,
        intent_terms: plan.intent.terms,
    });
    if (current.active) promote_current_items(diverse, current.predecessors, current.terms);
    if (limit !== null) diverse.splice(limit);
    const { bundles, forward_ids } = policy.flags.matrix_retrieval && deps.edges?.length
        ? conversation_bundles(diverse, deduped_admitted, deps.edges)
        : { bundles: new Map<string, readonly HydroNode[]>(), forward_ids: new Set<string>() };
    const context: ContextPacket = build_context_packet(diverse, query.token_budget ?? Number.POSITIVE_INFINITY, { query_terms: plan.intent.terms, bundles, forward_bundle_ids: forward_ids });
    const included_ids = new Set(context.items.map((n) => n.id));

    for (const item of ranked) {
        candidates.push({
            id: item.node.id,
            admitted: true,
            label: item.label,
            score: item.score,
            included: included_ids.has(item.node.id),
            reasons: [],
        });
    }

    // Step 6: optional Hopfield-style associative retrieval (pattern, not truth).
    const hopfield = associative_hopfield(policy, query_vector, deduped_admitted);

    const trace = build_associative_trace({
        query,
        plan,
        retrieved_count: retrieved.length,
        admitted_count: admitted.length,
        spread,
        spread_enabled,
        seed_count,
        matrix_query,
        matrix: channel_result.matrix,
        sparse_threshold: channel_result.sparse.threshold,
        matrix_retrieval: policy.flags.matrix_retrieval,
        seed_legacy_threshold: policy.seeds.legacy_threshold,
        candidates,
        context,
        cold_scans: deps.index.cold_scans,
        evidence_enabled,
        rerank_term_count: rerank_query.terms.length,
        ranked_candidate_count,
        rerank_depth,
        evidence_query,
    });

    return { kind: 'associative', items: ranked, context, trace, hopfield };
}
