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
 *  file  : src/server/routes/stats.ts
 *  usage : implements the LongMemory stats component
 */


import type { memory_stats } from '../../core/create_memory.js';
import type { route_handler } from '../app.js';

const counted = ['nodes', 'edges', 'worlds', 'entities', 'grounded_facts', 'working_memory'] as const;

export const stats_route: route_handler = async ({ runtime, query, header_space }) => {
    const requested = query.get('space') ?? header_space ?? undefined;
    const scopes = runtime.read_scopes(requested);
    const spaces = scopes === 'all' ? runtime.spaces : scopes;
    const totals: Record<(typeof counted)[number], number> = { nodes: 0, edges: 0, worlds: 0, entities: 0, grounded_facts: 0, working_memory: 0 };
    let first: memory_stats | null = null;
    for (const space of spaces) {
        const stats = await runtime.for_space(space.id).memory.getStats();
        first ??= stats;
        for (const key of counted) totals[key] += stats[key];
    }
    if (!first) first = await runtime.memory.getStats();
    return { data: { ...first, ...totals } };
};
