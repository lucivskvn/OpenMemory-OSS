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
 *  file  : src/core/recall/associative_channels.ts
 *  usage : associative recall scoring channels and per-signal helpers
 */

import { compute_activation } from '../../math/activation.js';
import { clamp01, sigmoid } from '../../math/utility.js';
import { project_node_decay, type decay_policy } from '../../memory/decay_engine.js';
import type { HydroEdge } from '../../types/hydro_edge.js';
import type { HydroNode } from '../../types/hydro_node.js';
import type { RecallLabel } from '../../types/recall_mode.js';
import { count_tokens } from '../output/context_builder.js';
import { memory_evidence_text } from '../scoring/evidence.js';
import { rank_indices, reciprocal_rank_fusion } from '../scoring/fusion.js';
import { matrix_fusion, select_sparse_seeds } from '../scoring/matrix_fusion.js';
import {
    normalize_recall_token,
    recall_document,
    recall_tokens,
    recall_vector,
    type RecallDocument,
    type RecallVector,
} from '../output/recall_text.js';
import type { temporal_preference } from './recall_planner.js';
import type { associative_policy, AssociativeBreakdown, AssociativeItem } from './associative_types.js';

const day_ms = 86_400_000;
const length_prior_saturation = 8;

export function cosine(a: RecallVector | null, b: RecallVector | null): number {
    if (!a || !b || a.values.length !== b.values.length) return 0;
    let dot = 0;
    for (let index = 0; index < a.values.length; index++) dot += a.values[index] * b.values[index];
    return a.norm === 0 || b.norm === 0 ? 0 : clamp01(dot / (a.norm * b.norm));
}

export function is_superseded(node: HydroNode): boolean {
    return node.temporal.superseded_at !== null || node.state.status === 'superseded';
}

export function conversation_of(node: HydroNode): string {
    return typeof node.metadata.conversation_id === 'string' ? node.metadata.conversation_id : '';
}

export function session_relevance(nodes: readonly HydroNode[], relevance: Float64Array): Map<string, number> {
    const grouped = new Map<string, number[]>();
    for (let index = 0; index < nodes.length; index++) {
        const key = conversation_of(nodes[index]);
        if (!key) continue;
        const bucket = grouped.get(key) ?? [];
        bucket.push(relevance[index]);
        grouped.set(key, bucket);
    }
    const scores = new Map<string, number>();
    let max = 0;
    for (const [key, values] of grouped) {
        values.sort((left, right) => right - left);
        let total = 0;
        for (let index = 0; index < Math.min(3, values.length); index++) total += values[index];
        scores.set(key, total);
        if (total > max) max = total;
    }
    if (max > 0) for (const [key, value] of scores) scores.set(key, value / max);
    return scores;
}

export function memory_similarity(left: HydroNode, right: HydroNode): number {
    const left_vector = recall_vector(left.vectors.semantic);
    const right_vector = recall_vector(right.vectors.semantic);
    if (left_vector && right_vector && left_vector.values.length === right_vector.values.length) {
        return cosine(left_vector, right_vector);
    }
    const left_terms = recall_document(left).frequencies;
    const right_terms = recall_document(right).frequencies;
    if (left_terms.size === 0 || right_terms.size === 0) return 0;
    let shared = 0;
    for (const term of left_terms.keys()) if (right_terms.has(term)) shared++;
    return shared / (left_terms.size + right_terms.size - shared);
}

function is_contradicted(node: HydroNode): boolean {
    return node.state.status === 'contradicted';
}

function is_emotional(node: HydroNode): boolean {
    return node.facets.emotional !== null || node.contract.use_for_emotional_context;
}

export const exception_query_re = /\b(?:all|always|any|ever|every|never|none|only|smoothly|without (?:a )?(?:problem|issue))\b/i;
export const aggregate_query_re = /\b(?:how many|total|list|which (?:items|events|activities|places)|what activities|all (?:the |of )?(?:items|events|activities|places))\b/i;
const exception_evidence_terms = ['except', 'fail', 'failed', 'failure', 'problem', 'issue', 'tough', 'challenge', 'difficult', 'disappointed', 'disappointing', 'wrong', 'weird', 'broke', 'broken', 'unable'] as const;
let exception_evidence_tokens: Set<string> | null = null;
const exception_tokens = (): Set<string> => (exception_evidence_tokens ??= new Set(exception_evidence_terms.flatMap(recall_tokens)));

function polarity_relevance(node: HydroNode, enabled: boolean, query_terms: readonly string[]): number {
    if (!enabled) return 0;
    const evidence_terms = new Set(recall_tokens(`${node.content.raw} ${node.content.summary}`));
    const failure_strength = [...exception_tokens()].reduce((sum, term) => sum + Number(evidence_terms.has(term)), 0);
    if (failure_strength === 0) return 0;
    const ignored = new Set(['all', 'always', 'any', 'ever', 'every', 'never', 'none', 'only', 'smooth', 'without']);
    const document = recall_document(node);
    let overlap = 0;
    for (const term of new Set(query_terms)) {
        if (!ignored.has(term) && document.frequencies.has(term)) overlap++;
    }
    return overlap >= 2 ? Math.min(1, failure_strength / 3) : 0;
}

const referential_turn_re = /\b(?:did it|did that|just did it|just did that|that one|this one|the same (?:thing|place|one)|so did i|me too)\b/i;
const pronoun_turn_re = /^(?:[^:\n]{1,32}:\s+)?(?:it|he|she|they|this|that|those|these)\b/i;
const question_turn_re = /\?\s*$/;

export function conversation_bundles(
    anchors: readonly AssociativeItem[],
    nodes: readonly HydroNode[],
    edges: readonly HydroEdge[],
    anchor_limit = 8,
    max_depth = 2,
): { bundles: Map<string, readonly HydroNode[]>; forward_ids: Set<string> } {
    const by_id = new Map(nodes.map((node) => [node.id, node]));
    const predecessor = new Map<string, string>();
    const successor = new Map<string, string>();
    for (const edge of edges) if (edge.type === 'refers_to') {
        predecessor.set(edge.from, edge.to);
        // a ranked turn that is itself the question, not the reply, needs its answer pulled
        // forward: the reply is whichever later turn's refers_to edge points back at it.
        if (!successor.has(edge.to)) successor.set(edge.to, edge.from);
    }
    const bundles = new Map<string, readonly HydroNode[]>();
    const forward_ids = new Set<string>();
    for (const anchor of anchors.slice(0, anchor_limit)) {
        const explicit = referential_turn_re.test(anchor.node.content.raw);
        const is_question = question_turn_re.test(anchor.node.content.raw);
        if (!explicit && !is_question && !(anchor.node.content.raw.length <= 512 && pronoun_turn_re.test(anchor.node.content.raw))) continue;
        const conversation = conversation_of(anchor.node);
        if (!conversation) continue;
        const neighbours: HydroNode[] = [];
        const visited = new Set([anchor.node.id]);
        let tokens = 0;
        const same_scope = (candidate: HydroNode) => conversation_of(candidate) === conversation
            && candidate.world.world_id === anchor.node.world.world_id
            && candidate.metadata.user_id === anchor.node.metadata.user_id;
        if (is_question) {
            let current = anchor.node.id;
            for (let depth = 0; depth < max_depth; depth++) {
                const next_id = successor.get(current);
                const next = next_id ? by_id.get(next_id) : undefined;
                if (!next || visited.has(next.id) || !same_scope(next) || next.temporal.observed_at < anchor.node.temporal.observed_at) break;
                visited.add(next.id);
                tokens += count_tokens(memory_evidence_text(next, { prefer_raw: true }));
                if (tokens > 256) break;
                neighbours.push(next);
                forward_ids.add(next.id);
                current = next.id;
            }
        }
        let current = anchor.node.id;
        for (let depth = 0; depth < max_depth; depth++) {
            const previous_id = predecessor.get(current);
            const previous = previous_id ? by_id.get(previous_id) : undefined;
            if (!previous || visited.has(previous.id) || !same_scope(previous) || previous.temporal.observed_at > anchor.node.temporal.observed_at) break;
            visited.add(previous.id);
            tokens += count_tokens(memory_evidence_text(previous, { prefer_raw: true }));
            if (!explicit && tokens > 256) break;
            neighbours.push(previous);
            current = previous.id;
        }
        if (neighbours.length > 0) bundles.set(anchor.node.id, neighbours);
    }
    return { bundles, forward_ids };
}

export function status_label_for(node: HydroNode, min_confidence: number): RecallLabel {
    if (is_superseded(node)) return 'superseded';
    if (is_contradicted(node)) return 'contradicted';
    if (is_emotional(node)) return 'emotional_residue';
    if (node.state.confidence < min_confidence) return 'weak_pattern';
    return 'active';
}

function bm25_weighted(
    query_weights: ReadonlyMap<string, number>,
    docs: readonly RecallDocument[],
    k1 = 1.5,
    b = 0.75,
): Float64Array {
    const scores = new Float64Array(docs.length);
    if (docs.length === 0 || query_weights.size === 0) return scores;

    const unique_query_terms = [...query_weights.keys()];
    const df = new Map(unique_query_terms.map((term) => [term, 0]));
    let total_len = 0;
    for (const doc of docs) {
        total_len += doc.length;
        for (const term of unique_query_terms) if (doc.frequencies.has(term)) df.set(term, (df.get(term) ?? 0) + 1);
    }
    const avg_len = total_len / docs.length || 1;
    const document_count = docs.length;

    let max = 0;
    for (let doc_index = 0; doc_index < docs.length; doc_index++) {
        const doc = docs[doc_index];
        let s = 0;
        for (const q of unique_query_terms) {
            const document_frequency = df.get(q) ?? 0;
            if (document_frequency === 0) continue;
            const idf = Math.log(1 + (document_count - document_frequency + 0.5) / (document_frequency + 0.5));
            const f = doc.frequencies.get(q) ?? 0;
            if (f === 0) continue;
            s += (query_weights.get(q) ?? 0) * idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + b * (doc.length / avg_len))));
        }
        scores[doc_index] = s * (doc.length / (doc.length + length_prior_saturation));
        if (scores[doc_index] > max) max = scores[doc_index];
    }

    if (max > 0) for (let index = 0; index < scores.length; index++) scores[index] /= max;
    return scores;
}

function relevance_model(
    query_weights: ReadonlyMap<string, number>,
    docs: readonly RecallDocument[],
    base: Float64Array,
    feedback_docs: number,
    feedback_terms: number,
    original_weight: number,
): ReadonlyMap<string, number> {
    const ranked: number[] = [];
    for (let index = 0; index < base.length; index++) if (base[index] > 0) ranked.push(index);
    if (ranked.length === 0) return query_weights;
    ranked.sort((left, right) => base[right] - base[left]);

    const feedback = ranked.slice(0, feedback_docs);
    let mass = 0;
    for (const index of feedback) mass += base[index];
    if (mass <= 0) return query_weights;

    const model = new Map<string, number>();
    for (const index of feedback) {
        const doc = docs[index];
        if (doc.length === 0) continue;
        const weight = base[index] / mass;
        for (const [term, frequency] of doc.frequencies) {
            if (term.length <= 2 || query_weights.has(term)) continue;
            model.set(term, (model.get(term) ?? 0) + (weight * frequency) / doc.length);
        }
    }
    if (model.size === 0) return query_weights;

    const expansion = [...model.entries()].sort((left, right) => right[1] - left[1]).slice(0, feedback_terms);
    let expansion_mass = 0;
    for (const [, weight] of expansion) expansion_mass += weight;
    if (expansion_mass <= 0) return query_weights;

    let query_mass = 0;
    for (const [, weight] of query_weights) query_mass += weight;
    if (query_mass <= 0) return query_weights;

    const merged = new Map<string, number>();
    for (const [term, weight] of query_weights) merged.set(term, (original_weight * weight) / query_mass);
    for (const [term, weight] of expansion) merged.set(term, ((1 - original_weight) * weight) / expansion_mass);
    return merged;
}

export function bm25_scores(
    query_terms: readonly string[],
    docs: readonly RecallDocument[],
    rm3: { enabled: boolean; feedback_docs: number; feedback_terms: number; original_weight: number },
    k1 = 1.5,
    b = 0.75,
): Float64Array {
    const normalized = query_terms.map(normalize_recall_token);
    const query_weights = new Map<string, number>();
    for (const term of normalized) query_weights.set(term, (query_weights.get(term) ?? 0) + 1);
    if (query_weights.size === 0 || docs.length === 0) return new Float64Array(docs.length);

    const base = bm25_weighted(query_weights, docs, k1, b);
    if (!rm3.enabled) return base;

    const expanded = relevance_model(query_weights, docs, base, rm3.feedback_docs, rm3.feedback_terms, rm3.original_weight);
    if (expanded === query_weights) return base;
    return bm25_weighted(expanded, docs, k1, b);
}

function entity_overlap(entities: readonly string[], document: RecallDocument): number {
    if (entities.length === 0) return 0;
    let matched = 0;
    for (const entity of entities) {
        const parts = recall_tokens(entity);
        if (parts.length > 0 && parts.every((part) => document.frequencies.has(part) || document.speaker_terms.has(part))) matched++;
    }
    return matched / entities.length;
}

// Named per-candidate score channels. Every Float64Array is indexed by the admitted-node
// position; consumers read channels.<name>[i] instead of tracking positional arrays.
export type associative_channel_scores = {
    vector: Float64Array;
    lexical: Float64Array;
    entity: Float64Array;
    direct: Float64Array;
    fusion: Float64Array;
    activation: Float64Array;
    emotional: Float64Array;
    speaker: Float64Array;
    preference: Float64Array;
    recency: Float64Array;
    polarity: Float64Array;
    entity_gate: Float64Array;
    matrix: Float64Array;
};

export type associative_channel_context = {
    admitted: readonly HydroNode[];
    query_terms: readonly string[];
    query_text: string;
    query_vector: RecallVector | null;
    resolved_entities: readonly string[];
    temporal: temporal_preference;
    at: number;
    policy: associative_policy;
    contradiction_pressure_of?: (node_id: string) => number;
    decay_policy?: Partial<decay_policy>;
    first_person_query: boolean;
    emotional_query: boolean;
    recommendation_query: boolean;
    exception_query: boolean;
};

export type associative_channel_result = {
    channels: associative_channel_scores;
    session: Map<string, number> | null;
    matrix: ReturnType<typeof matrix_fusion>;
    sparse: ReturnType<typeof select_sparse_seeds>;
    seeds: Map<string, number>;
};

export function compute_associative_channels(ctx: associative_channel_context): associative_channel_result {
    const { admitted, policy, at } = ctx;
    const weights = policy.weights;
    const documents = admitted.map((node) => recall_document(node));
    const lexical = bm25_scores(ctx.query_terms, documents, {
        enabled: policy.flags.rm3,
        feedback_docs: policy.budgets.rm3_feedback_docs,
        feedback_terms: policy.budgets.rm3_feedback_terms,
        original_weight: policy.budgets.rm3_original_weight,
    });
    const vector_channel = new Float64Array(admitted.length);
    const entity_channel = new Float64Array(admitted.length);
    const direct = new Float64Array(admitted.length);
    let oldest_observed = Number.POSITIVE_INFINITY;
    let newest_observed = Number.NEGATIVE_INFINITY;

    for (let node_index = 0; node_index < admitted.length; node_index++) {
        const node = admitted[node_index];
        const document = documents[node_index];
        const vector = cosine(ctx.query_vector, recall_vector(node.vectors.semantic));
        const entity = entity_overlap(ctx.resolved_entities, document);
        vector_channel[node_index] = vector;
        entity_channel[node_index] = entity;
        direct[node_index] = clamp01(0.5 * vector + 0.35 * lexical[node_index] + 0.15 * entity);
        if (node.temporal.observed_at < oldest_observed) oldest_observed = node.temporal.observed_at;
        if (node.temporal.observed_at > newest_observed) newest_observed = node.temporal.observed_at;
    }

    const fusion_weight = weights.fusion ?? 0;
    const fusion_channel = fusion_weight > 0 && admitted.length > 1
        ? reciprocal_rank_fusion([rank_indices(vector_channel), rank_indices(lexical)], admitted.length)
        : new Float64Array(admitted.length);
    const recency_weight = ctx.temporal ? weights.recency ?? 0 : 0;
    const observed_span = newest_observed - oldest_observed;
    const session_weight = weights.session ?? 0;
    const session = session_weight > 0 ? session_relevance(admitted, direct) : null;

    const activation_channel = new Float64Array(admitted.length);
    const emotional_channel = new Float64Array(admitted.length);
    const speaker_channel = new Float64Array(admitted.length);
    const preference_channel = new Float64Array(admitted.length);
    const recency_channel = new Float64Array(admitted.length);
    const polarity_channel = new Float64Array(admitted.length);
    const entity_gate = new Float64Array(admitted.length);
    const query_token_list = recall_tokens(ctx.query_text);
    for (let node_index = 0; node_index < admitted.length; node_index++) {
        const node = admitted[node_index];
        const vector = vector_channel[node_index];
        const lexical_score = lexical[node_index];
        const entity = entity_channel[node_index];
        const pressure = clamp01(ctx.contradiction_pressure_of?.(node.id) ?? 0);
        const age_days = Math.max(0, (at - node.temporal.observed_at) / day_ms);
        const memory_strength = ctx.decay_policy
            ? project_node_decay(node, at, ctx.decay_policy).activation
            : node.state.salience;
        const actr_raw = compute_activation([age_days + 1], {
            context_association: 0.5 * (node.state.salience + memory_strength),
            task_relevance: 0.5 * (vector + lexical_score),
            grounding_relevance: node.grounding.grounding_score,
            contradiction_penalty: pressure,
        });
        activation_channel[node_index] = clamp01(sigmoid(actr_raw));
        emotional_channel[node_index] = ctx.emotional_query && is_emotional(node) ? (node.facets.emotional?.weight ?? 0.5) * Math.max(vector, lexical_score, entity) : 0;
        const role = typeof node.metadata.role === 'string' ? node.metadata.role.toLowerCase() : '';
        speaker_channel[node_index] = ctx.first_person_query ? role === 'user' ? 1 : role === 'assistant' ? 0 : 0.5 : 0;
        preference_channel[node_index] = ctx.recommendation_query && node.content.claims?.some((claim) => claim.kind === 'preference') ? 1 : 0;
        const observed_position = observed_span > 0 ? (node.temporal.observed_at - oldest_observed) / observed_span : 0;
        recency_channel[node_index] = ctx.temporal === 'latest'
            ? observed_position
            : ctx.temporal === 'earliest' ? 1 - observed_position : 0;
        polarity_channel[node_index] = polarity_relevance(node, ctx.exception_query, query_token_list);
        entity_gate[node_index] = ctx.resolved_entities.length === 0 ? 1 : 0.35 + 0.65 * sigmoid(8 * (entity - 0.5));
    }

    const matrix = matrix_fusion([
        { name: 'vector', values: vector_channel, weight: policy.columns.vector },
        { name: 'lexical', values: lexical, weight: policy.columns.lexical },
        { name: 'activation', values: activation_channel, weight: policy.columns.activation },
        { name: 'speaker', values: speaker_channel, weight: ctx.first_person_query ? policy.columns.speaker : 0 },
        { name: 'temporal', values: recency_channel, weight: ctx.temporal ? policy.columns.temporal : 0 },
        { name: 'polarity', values: polarity_channel, weight: ctx.exception_query ? policy.columns.polarity : 0 },
        { name: 'preference', values: preference_channel, weight: ctx.recommendation_query ? policy.columns.preference : 0 },
    ]);
    const matrix_channel = new Float64Array(admitted.length);
    for (let index = 0; index < admitted.length; index++) matrix_channel[index] = matrix.scores[index] * entity_gate[index];
    const sparse = select_sparse_seeds(admitted.map((node) => node.id), matrix_channel, {
        quantile: policy.seeds.quantile,
        max_seeds: policy.seeds.max_seeds,
        max_density: policy.seeds.max_density,
    });
    const matrix_query = policy.flags.matrix_retrieval && ctx.exception_query;
    const seeds = new Map<string, number>();
    if (!policy.flags.matrix_retrieval || !matrix_query) {
        for (let index = 0; index < admitted.length; index++) {
            if (direct[index] > policy.seeds.legacy_threshold) seeds.set(admitted[index].id, direct[index]);
        }
    } else {
        for (const [id, value] of sparse.seeds) seeds.set(id, value);
    }

    return {
        channels: {
            vector: vector_channel,
            lexical,
            entity: entity_channel,
            direct,
            fusion: fusion_channel,
            activation: activation_channel,
            emotional: emotional_channel,
            speaker: speaker_channel,
            preference: preference_channel,
            recency: recency_channel,
            polarity: polarity_channel,
            entity_gate,
            matrix: matrix_channel,
        },
        session,
        matrix,
        sparse,
        seeds,
    };
}

// Steps 1-7 score combination for a single admitted node; kept pure so the ranking loop
// only handles ordering.
export type associative_item_score_context = {
    weights: associative_policy['weights'];
    fusion_weight: number;
    recency_weight: number;
    session_weight: number;
    matrix_query: boolean;
    exception_query: boolean;
    seeds: ReadonlyMap<string, number> | ReadonlySet<string>;
    spread_activation: ReadonlyMap<string, number>;
    session_scores: ReadonlyMap<string, number> | null;
    calendar_adjustment: number;
    status_penalty_weight: number;
    min_confidence: number;
};

export function score_associative_item(
    node: HydroNode,
    index: number,
    channels: associative_channel_scores,
    ctx: associative_item_score_context,
): { score: number; label: RecallLabel; breakdown: Omit<AssociativeBreakdown, 'score'> } {
    const vector = channels.vector[index];
    const lexical = channels.lexical[index];
    const entity = channels.entity[index];
    const spread_value = clamp01(ctx.spread_activation.get(node.id) ?? 0);
    const activation = channels.activation[index];
    const emotional = channels.emotional[index];
    const speaker = channels.speaker[index];
    const preference = channels.preference[index];
    const polarity = channels.polarity[index];
    const entity_gate = channels.entity_gate[index];
    const label = status_label_for(node, ctx.min_confidence);
    // an unresolved contradiction is exactly the evidence an "did X always go smoothly"
    // question wants surfaced, so exception queries don't pay the usual reliability penalty for it.
    const status_penalty =
        label === 'superseded' || (label === 'contradicted' && !ctx.exception_query) ? ctx.status_penalty_weight : 0;
    const fusion = channels.fusion[index];
    const recency = channels.recency[index];
    const session = ctx.session_scores?.get(conversation_of(node)) ?? 0;

    const direct_score =
        ctx.weights.vector * vector +
        ctx.weights.lexical * lexical +
        ctx.weights.entity * entity +
        ctx.weights.activation * activation +
        ctx.weights.emotional * emotional +
        ctx.weights.speaker * speaker +
        ctx.weights.preference * preference +
        ctx.fusion_weight * fusion +
        ctx.recency_weight * recency +
        ctx.session_weight * session -
        status_penalty;
    const matrix_score = channels.matrix[index];
    const graph_gain = ctx.matrix_query && !ctx.seeds.has(node.id) ? ctx.weights.spread * spread_value : 0;
    const matrix_residual = 0.04 * (matrix_score - 0.5);
    const polarity_gain = ctx.matrix_query ? 0.2 * polarity : 0;
    const score = (ctx.matrix_query
        ? direct_score + matrix_residual + graph_gain + polarity_gain
        : direct_score + ctx.weights.spread * spread_value) + ctx.calendar_adjustment;

    return {
        score,
        label,
        breakdown: {
            vector,
            lexical,
            entity,
            activation,
            spread: spread_value,
            emotional,
            speaker,
            preference,
            fusion,
            recency,
            session,
            status_penalty,
            matrix: matrix_score,
            polarity,
            entity_gate,
            graph_gain,
            calendar_adjustment: ctx.calendar_adjustment,
        },
    };
}

export function promote_current_items(
    items: AssociativeItem[],
    predecessors: ReadonlyMap<string, readonly string[]>,
    current_terms: ReadonlySet<string>,
): void {
    const by_id = new Map(items.map((item) => [item.node.id, item]));
    for (const replacement of [...items]) {
        if (is_superseded(replacement.node)) continue;
        const pending = [...(predecessors.get(replacement.node.id) ?? [])];
        const visited = new Set<string>([replacement.node.id]);
        let before = items.indexOf(replacement);
        while (pending.length) {
            const id = pending.pop()!;
            if (visited.has(id)) continue;
            visited.add(id);
            pending.push(...(predecessors.get(id) ?? []));
            const previous = by_id.get(id);
            if (!previous || !is_superseded(previous.node)
                || previous.node.world.world_id !== replacement.node.world.world_id
                || previous.node.metadata.user_id !== replacement.node.metadata.user_id) continue;
            const topics = new Set(previous.node.content.claims?.map((claim) => claim.topic));
            const relevant = replacement.node.content.claims?.some((claim) => topics.has(claim.topic)
                && recall_tokens(`${claim.kind} ${claim.predicate} ${claim.object}`).some((term) => current_terms.has(term)));
            if (relevant) before = Math.min(before, items.indexOf(previous));
        }
        const after = items.indexOf(replacement);
        if (after > before) { items.splice(after, 1); items.splice(before, 0, replacement); }
    }
}
