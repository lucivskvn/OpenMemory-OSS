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
 *  file  : src/server/routes/entities.ts
 *  usage : implements the LongMemory entities component
 */


import type { route_handler } from '../app.js';
import { assert_world_readable } from '../../mcp/security/permissions.js';
import { api_error } from '../middleware/errors.js';

export const entities_route: route_handler = async ({ runtime, params, query, header_space }) => {
    const requested = query.get('space') ?? header_space ?? undefined;
    const scopes = runtime.read_scopes(requested);
    const spaces = scopes === 'all' ? runtime.spaces : scopes;
    for (const space of spaces) {
        const child = runtime.for_space(space.id);
        const entity = await child.memory.getEntity(params.id);
        if (!entity) continue;
        const worlds = (await Promise.all(entity.world_ids.map((id) => child.memory.getWorld(id)))).filter((world) => world !== null);
        const visible = worlds.filter((world) => {
            try { assert_world_readable(child.access, world); return true; } catch { return false; }
        });
        if (child.access.project_id && !visible.length) throw new api_error(403, 'permission_denied', `Permission denied for entity: ${entity.id}`);
        return { data: { ...entity, world_ids: visible.map((world) => world.id), space: space.id, space_label: space.label } };
    }
    throw new api_error(404, 'entity_not_found', 'Entity not found');
};
