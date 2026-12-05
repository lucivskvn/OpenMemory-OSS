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
 *  file  : src/core/recall/dedupe_assertions.ts
 *  usage : collapses exact duplicate assertions before recall scoring
 */

import type { HydroNode } from '../types/hydro_node.js';

// Re-ingested identical content creates independent nodes that each consume k-slots
// and token budget with byte-identical evidence. Identity is (world, speaker,
// canonical text):
// - not content_hash, whose default policy mixes temporal fields into the hash, so
//   every re-ingest of identical text hashes differently and nothing would collapse
// - speaker stays in the key because the same sentence asserted by the user and by
//   the assistant are distinct memories with different trust implications
// The representative is the newest assertion by recorded_at, not retrieval position,
// because index ordering is an implementation detail of the store.
export function dedupe_assertions(nodes: readonly HydroNode[]): HydroNode[] {
    const deduped = new Map<string, HydroNode>();
    let duplicates = 0;
    for (const node of nodes) {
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
    return duplicates ? [...deduped.values()] : [...nodes];
}
