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
 *  file  : src/mcp/resources/common.ts
 *  usage : implements the LongMemory common component
 */


import type { ReadResourceResult as read_resource_result } from '@modelcontextprotocol/sdk/types.js';
import type { mcp_runtime } from '../runtime.js';
import { mcp_permission_error } from '../security/permissions.js';
import { store_error } from '../../stores/errors.js';

export const json_resource = (uri: URL | string, value: unknown): read_resource_result => ({
    contents: [{ uri: String(uri), mimeType: 'application/json', text: JSON.stringify(value) }],
});

// A resource read must never create a project hierarchy. Every project-scoped resource returns
// this shape when the root world is absent so callers see a normal empty answer instead of a write.
export const missing_project_resource = (
    uri: URL | string,
    project_id: string,
    space: { id: string; label: string },
    empty: Record<string, unknown> = {},
): read_resource_result => json_resource(uri, {
    project_id,
    project_missing: true,
    space: space.id,
    space_label: space.label,
    ...empty,
});

export const variable = (values: Record<string, string | string[]>, key: string): string => {
    const value = values[key];
    if (Array.isArray(value)) return value[0] ?? '';
    return value ?? '';
};

// Resource reads expose the same memory data as the read tools, so they go through the same
// audit log under a `resource:<name>` tool label. Permission checks still live inside each
// handler; this wrapper only records the outcome.
export async function run_audited_resource(
    runtime: mcp_runtime,
    resource: string,
    uri: URL,
    values: Record<string, string | string[]>,
    operation: () => Promise<read_resource_result>,
): Promise<read_resource_result> {
    const started_at = Date.now();
    const project_id = variable(values, 'project_id') || runtime.access.project_id;
    const record = (outcome: 'allowed' | 'denied' | 'error', error: string | null) => runtime.audit.record({
        tool: `resource:${resource}`,
        user_id: runtime.access.user_id,
        project_id,
        space: runtime.requested_space ?? runtime.space_id,
        outcome, dry_run: null, started_at, completed_at: Date.now(), error,
    });
    try {
        const result = await operation();
        record('allowed', null);
        return result;
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const denied = error instanceof mcp_permission_error
            || (!(error instanceof store_error) && /not allowed|read-only|permission denied|forbidden/i.test(message));
        record(denied ? 'denied' : 'error', message);
        throw error;
    }
}