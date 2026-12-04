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
*  file  : src/stores/types.ts
*  usage : implements the LongMemory types component
*/


import type { EdgeExecutionResult } from '../core/edges/edge_context.js';
import type { EdgeRegistry } from '../core/edges/edge_registry.js';
import type { IngestResult } from '../core/engine/ingest_engine.js';
import type { GroundedFact } from '../core/grounding/exocortex.js';
import type { MemorySketches, MemorySketchOperation } from '../core/math/sketches.js';
import type { Entity } from '../core/types/entity.js';
import type { HydroEdge } from '../core/types/hydro_edge.js';
import type { HydroNode } from '../core/types/hydro_node.js';
import type { World } from '../core/types/world.js';
import type { IntegrityReport } from './sqlite/integrity.js';
import type { NodeQueryOptions, StrictQueryOptions } from './sqlite/queries.js';

// SqliteStore is the only backend today; the union stays single-member until a second
// store (e.g. Postgres) ships, at which point the kind narrows nothing and widens here.
export type StoreKind = 'sqlite';

export type memory_maintenance_event = {
    kind: 'decay' | 'reinforce';
    at: number;
    node_ids: string[];
    details?: Record<string, unknown>;
};

// The durable-state seam between the engine and its persistence backend. SqliteStore is the
// only implementation; the interface exists so tests and migration tooling can substitute a
// double and so a second backend has one contract to satisfy. Method failures must surface
// as store_error (see ./errors.js) so callers can distinguish infrastructure failures from
// permission denials without inspecting messages.
export interface MemoryStore {
    readonly kind: StoreKind;
    transaction<T>(operation: () => T): T;
    save_node(node: HydroNode): void;
    load_node(node_id: string): HydroNode | null;
    load_edge(edge_id: string): HydroEdge | null;
    save_batch(nodes: readonly HydroNode[], edges?: readonly HydroEdge[]): void;
    persist_maintenance(nodes: readonly HydroNode[], event: memory_maintenance_event): void;
    persist_ingest(result: IngestResult): void;
    execute_edge_transaction(edge: HydroEdge, registry?: EdgeRegistry): EdgeExecutionResult;
    query_current_truth(options: NodeQueryOptions): HydroNode[];
    query_historical_truth(options: NodeQueryOptions): HydroNode[];
    query_strict_candidates(options: StrictQueryOptions): HydroNode[];
    save_sketch_state(key: string, sketches: MemorySketches, at?: number): void;
    save_sketch_operations(key: string, operations: readonly MemorySketchOperation[], at: number): void;
    load_sketch_state(key: string): MemorySketches | null;
    load_nodes(): HydroNode[];
    load_edges(): HydroEdge[];
    load_worlds(): World[];
    load_entities(): Entity[];
    load_grounded_facts(): GroundedFact[];
    save_world(world: World, sync_references?: boolean): void;
    add_world_node_ref(world_id: string, node_id: string): void;
    add_world_edge_ref(world_id: string, edge_id: string): void;
    save_entity(entity: Entity): void;
    save_grounded_fact(fact: GroundedFact): void;
    append_cold_log(payload: unknown, event_id?: string, recorded_at?: number): number;
    check_integrity(): IntegrityReport;
    close(): void;
}
