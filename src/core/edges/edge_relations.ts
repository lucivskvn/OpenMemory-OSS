/*
*      __                      __  ___
*     / /   ____  ____  ____ _/  |/  /__  ____ ___  ____  _______  __
*    / /   / __ \/ __ \/ __ `/ /|_/ / _ \/ __ `__ \/ __ \/ ___/ / / /
*   / /___/ /_/ / / / / /_/ / /  / /  __/ / / / / /_/ / /  / /_/ /
*  /_____/\____/_/ /_/\__, /_/  /_/\___/_/ /_/ /_/ /____/_/   \__, /
                     /____/                                 /____/
 *
 *  cavira oss (c) 2026  -  nullure (c) 2026
 *  ----------------------------------------------------------
 *  file  : src/core/edges/edge_relations.ts
 *  usage : implements the LongMemory edge relations component
 */


export type SemanticShift = {
    from: string;
    to: string;
    at: number;
    note: string;
};

// The relation bookkeeping half of EdgeContext: alias resolution, containment,
// references/derivations/support, history links, and semantic shifts. It owns no nodes;
// EdgeContext delegates here and composes it into the transaction snapshot.
export class EdgeRelations {
    private resolver = new Map<string, string>();
    private containment = new Map<string, Set<string>>();
    private references = new Map<string, Set<string>>();
    private derivations = new Map<string, Set<string>>();
    private supports = new Map<string, string[]>();
    private history = new Map<string, string>();
    private semantic_shifts: SemanticShift[] = [];

    set_alias(alias_id: string, canonical_id: string): void {
        this.resolver.set(alias_id, canonical_id);
    }

    resolve_entity(id: string): string {
        let current = id;
        const seen = new Set<string>();
        while (this.resolver.has(current) && !seen.has(current)) {
            seen.add(current);
            current = this.resolver.get(current) as string;
        }
        return current;
    }

    add_containment(parent_id: string, child_id: string): void {
        let set = this.containment.get(parent_id);
        if (!set) {
            set = new Set<string>();
            this.containment.set(parent_id, set);
        }
        set.add(child_id);
    }

    children_of(parent_id: string): string[] {
        return [...(this.containment.get(parent_id) ?? new Set<string>())];
    }

    add_reference(from_id: string, to_id: string): void {
        this.add_to_set_map(this.references, from_id, to_id);
    }

    add_derivation(derived_id: string, source_id: string): void {
        this.add_to_set_map(this.derivations, derived_id, source_id);
    }

    sources_of(derived_id: string): string[] {
        return [...(this.derivations.get(derived_id) ?? new Set<string>())];
    }

    add_support(target_id: string, source_id: string): void {
        const list = this.supports.get(target_id) ?? [];
        list.push(source_id);
        this.supports.set(target_id, list);
    }

    supports_of(target_id: string): string[] {
        return [...(this.supports.get(target_id) ?? [])];
    }

    link_history(old_id: string, new_id: string): void {
        this.history.set(old_id, new_id);
    }

    successor_of(old_id: string): string | undefined {
        return this.history.get(old_id);
    }

    record_semantic_shift(from_id: string, to_id: string, at: number, note: string): void {
        this.semantic_shifts.push({ from: from_id, to: to_id, at, note });
    }

    shifts(): SemanticShift[] {
        return [...this.semantic_shifts];
    }

    private add_to_set_map(map: Map<string, Set<string>>, key: string, value: string): void {
        let set = map.get(key);
        if (!set) {
            set = new Set<string>();
            map.set(key, set);
        }
        set.add(value);
    }

    snapshot(): EdgeRelationsSnapshot {
        return {
            resolver: new Map(this.resolver),
            containment: clone_set_map(this.containment),
            references: clone_set_map(this.references),
            derivations: clone_set_map(this.derivations),
            supports: clone_array_map(this.supports),
            history: new Map(this.history),
            semantic_shifts: [...this.semantic_shifts],
        };
    }

    restore(snap: EdgeRelationsSnapshot): void {
        this.resolver = new Map(snap.resolver);
        this.containment = clone_set_map(snap.containment);
        this.references = clone_set_map(snap.references);
        this.derivations = clone_set_map(snap.derivations);
        this.supports = clone_array_map(snap.supports);
        this.history = new Map(snap.history);
        this.semantic_shifts = [...snap.semantic_shifts];
    }
}

export type EdgeRelationsSnapshot = {
    resolver: Map<string, string>;
    containment: Map<string, Set<string>>;
    references: Map<string, Set<string>>;
    derivations: Map<string, Set<string>>;
    supports: Map<string, string[]>;
    history: Map<string, string>;
    semantic_shifts: SemanticShift[];
};

function clone_set_map(map: Map<string, Set<string>>): Map<string, Set<string>> {
    const out = new Map<string, Set<string>>();
    for (const [k, v] of map) out.set(k, new Set(v));
    return out;
}

function clone_array_map(map: Map<string, string[]>): Map<string, string[]> {
    const out = new Map<string, string[]>();
    for (const [k, v] of map) out.set(k, [...v]);
    return out;
}
