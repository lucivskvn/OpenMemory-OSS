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
 *  file  : src/core/edges/edge_context.ts
 *  usage : implements the LongMemory edge context component
 */


import { deep_freeze } from '../memory/durable_graph.js';
import { hash_merkle_children } from '../hash/merkle.js';
import { compare_strings } from '../hash/canonical_json.js';
import type { HydroEdge } from '../types/hydro_edge.js';
import type {
    HydroNode,
    NodeGrounding,
    NodeTemporal,
} from '../types/hydro_node.js';
import type { NodeState } from '../types/node_state.js';
import type { Provenance, SourceTraceEntry } from '../types/provenance.js';
import type { Contradiction } from '../types/contradiction.js';
import { EdgeRelations } from './edge_relations.js';
import type { EdgeRelationsSnapshot } from './edge_relations.js';

export type { SemanticShift } from './edge_relations.js';
import type { SemanticShift } from './edge_relations.js';

export type EdgeAuditEntry = {
    edge_id: string;
    edge_type: string;
    at: number;
    affected_node_ids: string[];
    summary: string;
};

export type HandlerOutcome = {
    affected_node_ids: string[];
    notes: string[];
};

export type EdgeHandler = {
    type: string;
    run(edge: HydroEdge, ctx: EdgeContext): HandlerOutcome;
};

export type EdgeExecutionResult = {
    ok: true;
    edge: HydroEdge;
    affected_node_ids: string[];
    audit: EdgeAuditEntry;
    notes: string[];
};

type ContextSnapshot = {
    nodes: Map<string, HydroNode>;
    dirty_node_ids: Set<string>;
    contradictions: Map<string, Contradiction>;
    relations: EdgeRelationsSnapshot;
    pressure: Map<string, number>;
    audit: EdgeAuditEntry[];
};

export class EdgeContext {
    private nodes = new Map<string, HydroNode>();
    private dirty_node_ids = new Set<string>();
    private contradictions = new Map<string, Contradiction>();
    private readonly relations = new EdgeRelations();
    private pressure = new Map<string, number>();
    private audit: EdgeAuditEntry[] = [];

    readonly now: number;

    constructor(options: { now?: number; nodes?: readonly HydroNode[] } = {}) {
        this.now = options.now ?? Date.now();
        for (const node of options.nodes ?? []) this.nodes.set(node.id, deep_freeze(node));
    }



    add_node(node: HydroNode): HydroNode {
        this.nodes.set(node.id, deep_freeze(node));
        this.dirty_node_ids.add(node.id);
        return node;
    }

    get_node(id: string): HydroNode {
        const node = this.nodes.get(id);
        if (!node) throw new Error(`EdgeContext: node not found: ${id}`);
        return node;
    }

    has_node(id: string): boolean {
        return this.nodes.has(id);
    }

    node_list(): HydroNode[] {
        return [...this.nodes.values()];
    }

    changed_node_list(): HydroNode[] {
        return [...this.dirty_node_ids].map((id) => this.get_node(id));
    }

    private put_node(node: HydroNode): HydroNode {
        const frozen = deep_freeze(node);
        this.nodes.set(frozen.id, frozen);
        this.dirty_node_ids.add(frozen.id);
        return frozen;
    }

    update_node_state(id: string, patch: Partial<NodeState>): HydroNode {
        const node = this.get_node(id);
        return this.put_node({ ...node, state: { ...node.state, ...patch } });
    }

    update_node_temporal(id: string, patch: Partial<NodeTemporal>): HydroNode {
        const node = this.get_node(id);
        return this.put_node({ ...node, temporal: { ...node.temporal, ...patch } });
    }

    update_node_grounding(id: string, patch: Partial<NodeGrounding>): HydroNode {
        const node = this.get_node(id);
        return this.put_node({ ...node, grounding: { ...node.grounding, ...patch } });
    }

    append_provenance_source(id: string, entry: SourceTraceEntry): HydroNode {
        const node = this.get_node(id);
        const provenance: Provenance = {
            ...node.provenance,
            source_trace: [...node.provenance.source_trace, entry],
        };
        return this.put_node({ ...node, provenance });
    }

    // ---- contradictions --------------------------------------------------

    add_contradiction(node_a: string, node_b: string, pressure: number): Contradiction {
        const id = `contradiction:${node_a}|${node_b}`;
        const contradiction: Contradiction = {
            id,
            node_a: node_a,
            node_b: node_b,
            severity: pressure,
            created_at: this.now,
            resolved: false,
            pressure,
        };
        this.contradictions.set(id, contradiction);
        return contradiction;
    }

    get_contradiction(id: string): Contradiction | undefined {
        return this.contradictions.get(id);
    }

    unresolved_contradictions(): Contradiction[] {
        return [...this.contradictions.values()].filter((c) => !c.resolved);
    }

    bump_pressure(id: string, delta: number): number {
        const next = (this.pressure.get(id) ?? 0) + delta;
        this.pressure.set(id, next);
        return next;
    }

    pressure_of(id: string): number {
        return this.pressure.get(id) ?? 0;
    }

    // ---- entity resolution ----------------------------------------------

    set_alias(alias_id: string, canonical_id: string): void {
        this.relations.set_alias(alias_id, canonical_id);
    }

    resolve_entity(id: string): string {
        return this.relations.resolve_entity(id);
    }

    // ---- containment / worlds -------------------------------------------

    add_containment(parent_id: string, child_id: string): void {
        this.relations.add_containment(parent_id, child_id);
    }

    children_of(parent_id: string): string[] {
        return this.relations.children_of(parent_id);
    }

    /** Merkle root over the content hashes of a parent's contained children. */
    world_merkle_root(parent_id: string): string {
        const hashes = this.children_of(parent_id)
            .map((id) => this.get_node(id).content_hash)
            .sort(compare_strings);
        return hash_merkle_children(hashes);
    }

    // ---- references / derivations / support / drift ---------------------

    add_reference(from_id: string, to_id: string): void {
        this.relations.add_reference(from_id, to_id);
    }

    add_derivation(derived_id: string, source_id: string): void {
        this.relations.add_derivation(derived_id, source_id);
    }

    sources_of(derived_id: string): string[] {
        return this.relations.sources_of(derived_id);
    }

    add_support(target_id: string, source_id: string): void {
        this.relations.add_support(target_id, source_id);
    }

    supports_of(target_id: string): string[] {
        return this.relations.supports_of(target_id);
    }

    link_history(old_id: string, new_id: string): void {
        this.relations.link_history(old_id, new_id);
    }

    successor_of(old_id: string): string | undefined {
        return this.relations.successor_of(old_id);
    }

    record_semantic_shift(from_id: string, to_id: string, note: string): void {
        this.relations.record_semantic_shift(from_id, to_id, this.now, note);
    }

    shifts(): SemanticShift[] {
        return this.relations.shifts();
    }

    // ---- audit -----------------------------------------------------------

    write_audit(edge: HydroEdge, affected_node_ids: string[], summary: string): EdgeAuditEntry {
        const entry: EdgeAuditEntry = {
            edge_id: edge.id,
            edge_type: edge.type,
            at: this.now,
            affected_node_ids: affected_node_ids,
            summary,
        };
        this.audit.push(entry);
        return entry;
    }

    audit_log(): EdgeAuditEntry[] {
        return [...this.audit];
    }

    // ---- transaction control --------------------------------------------

    snapshot(): ContextSnapshot {
        return {
            nodes: new Map(this.nodes),
            dirty_node_ids: new Set(this.dirty_node_ids),
            contradictions: new Map(this.contradictions),
            relations: this.relations.snapshot(),
            pressure: new Map(this.pressure),
            audit: [...this.audit],
        };
    }

    restore(snap: ContextSnapshot): void {
        this.nodes = new Map(snap.nodes);
        this.dirty_node_ids = new Set(snap.dirty_node_ids);
        this.contradictions = new Map(snap.contradictions);
        this.relations.restore(snap.relations);
        this.pressure = new Map(snap.pressure);
        this.audit = [...snap.audit];
    }
}
