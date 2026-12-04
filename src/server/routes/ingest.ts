/*
*      __                      __  ___
*     / /   ____  ____  ____ _/  |/  /__  ____ ___  ____  _______  __
*    / /   / __ `/ __ `/ __ `/ /|_/ / _ \/ __ `__ \/ __ \/ ___/ / / /
*   / /___/ /_/ / / / / /_/ / /  / /  __/ / / / / / /_/ / /  / /_/ /
*  /_____/\____/_/ /_/\__, /_/  /_/\___/_/ /_/ /_/ /_/\____/_/   \__, /
                     /____/                                 /____/
 *
 *  cavira oss (c) 2026  -  nullure (c) 2026
 *  ----------------------------------------------------------
 *  file  : src/server/routes/ingest.ts
 *  usage : accepts a memory event in a writable space
 */


import type { memory_event } from '../../core/create_memory.js';
import type { GroundingSourceKind } from '../../core/grounding/types.js';
import { facet_names } from '../../core/types/facets.js';
import { resolve_user } from '../../mcp/security/permissions.js';
import type { route_handler } from '../types.js';
import { api_error, expect_record, optional_array, optional_boolean, optional_number, optional_record, optional_string, required_string } from '../middleware/errors.js';

const facets: ReadonlySet<string> = new Set(facet_names);
const source_kinds: ReadonlySet<string> = new Set<GroundingSourceKind>(['tool', 'api', 'document', 'database', 'sensor', 'worlddb', 'manual']);

export const ingest_route: route_handler = async ({ body, config, runtime, header_space }) => {
    const input = expect_record(body);
    optional_string(input, 'user_id');
    optional_string(input, 'space');
    required_string(input, 'text');
    for (const key of ['id', 'world', 'zone', 'grounding_ref', 'facet_hint']) optional_string(input, key);
    if (input.facet_hint !== undefined && !facets.has(input.facet_hint as string)) throw new api_error(400, 'validation_error', 'facet_hint must be episodic, semantic, procedural, emotional, or reflective');
    for (const key of ['at', 'observed_at', 'valid_from']) optional_number(input, key);
    optional_number(input, 'valid_to', true);
    optional_boolean(input, 'external');
    optional_array(input, 'tags', 'string');
    optional_array(input, 'vector', 'number');
    optional_array(input, 'entity_hints');
    for (const key of ['source', 'contract', 'metadata']) optional_record(input, key);
    if (input.source !== undefined) {
        const source = input.source as Record<string, unknown>;
        if (typeof source.id !== 'string' || !source.id.trim()) throw new api_error(400, 'validation_error', 'source.id must be a non-empty string');
        if (typeof source.kind !== 'string' || !source_kinds.has(source.kind)) throw new api_error(400, 'validation_error', 'source.kind must be tool, api, document, database, sensor, worlddb, or manual');
        if (typeof source.reliability !== 'number' || !Number.isFinite(source.reliability) || source.reliability < 0 || source.reliability > 1) throw new api_error(400, 'validation_error', 'source.reliability must be a number between 0 and 1');
    }
    const requested = typeof input.space === 'string' ? input.space : header_space ?? undefined;
    const space = runtime.write_scope(requested);
    const child = runtime.for_space(space.id);
    const requested_user = typeof input.user_id === 'string' ? input.user_id : undefined;
    const user_id = config.control_db_path ? resolve_user(child.access, requested_user) : requested_user ?? child.access.user_id;
    const { space: _space, ...event } = input;
    void _space;
    const result = await child.memory.ingest({ ...event, user_id } as unknown as memory_event);
    return { status: 201, data: { ...result, space: space.id, space_label: space.label } };
};
