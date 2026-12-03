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
 *  file  : src/server/routes/worlds.ts
 *  usage : implements the LongMemory worlds component
 */


import type { route_handler } from '../app.js';
import { assert_world_readable } from '../../mcp/security/permissions.js';
import { api_error } from '../middleware/errors.js';

export const worlds_route: route_handler = async ({ runtime, params, query, header_space }) => {
    const requested = query.get('space') ?? header_space ?? undefined;
    const scopes = runtime.read_scopes(requested);
    const spaces = scopes === 'all' ? runtime.spaces : scopes;
    for (const space of spaces) {
        const child = runtime.for_space(space.id);
        const world = await child.memory.getWorld(params.id);
        if (world) {
            try {
                assert_world_readable(child.access, world);
            } catch {
                throw new api_error(403, 'permission_denied', `Permission denied for world: ${params.id}`);
            }
            return { data: { ...world, space: space.id, space_label: space.label } };
        }
    }
    throw new api_error(404, 'world_not_found', 'World not found');
};

export const worlds_list_route: route_handler = async ({ runtime, query, header_space }) => {
    const zone = query.get('zone');
    if (zone && !['endocortex', 'exocortex', 'mixed'].includes(zone)) throw new api_error(400, 'validation_error', 'zone must be endocortex, exocortex, or mixed');
    const raw_limit = query.get('limit');
    const limit = raw_limit === null ? undefined : Number(raw_limit);
    if (limit !== undefined && (!Number.isInteger(limit) || limit < 1)) throw new api_error(400, 'validation_error', 'limit must be a positive integer');
    const requested = query.get('space') ?? header_space ?? undefined;
    const scopes = runtime.read_scopes(requested);
    const spaces = scopes === 'all' ? runtime.spaces : scopes;
    const worlds: unknown[] = [];
    const seen = new Set<string>();
    for (const space of spaces) {
        const child = runtime.for_space(space.id);
        const listed = await child.memory.listWorlds({ zone: zone as 'endocortex' | 'exocortex' | 'mixed' | undefined, limit });
        for (const world of listed) {
            try {
                assert_world_readable(child.access, world);
            } catch {
                continue;
            }
            const key = `${space.id}:${world.id}`;
            if (seen.has(key)) continue;
            seen.add(key);
            worlds.push({ ...world, space: space.id, space_label: space.label });
        }
    }
    return { data: worlds };
};
