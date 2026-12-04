/*
*      __                      __  ___
*     / /   ____  ____  ____ _/  |/  /__  ____ ___  ____  _______  __
*    / /   / __ `/ __ `/ __ `/ /|_/ / _ / __ `__ / __ / ___/ / / /
*   / /___/ /_/ / / / / /_/ / /  / /  __/ / / / / / /_/ / /  / /_/ /
*  /_____/\____/_/ /_//____/_/   \__, /
*                      /____/                                 /____/
*
*  cavira oss (c) 2026  -  nullure (c) 2026
*  ----------------------------------------------------------
*  file  : src/core/migration/migration_report.test.ts
*  usage  : verifies migration report serialization to disk
*/

import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { write_migration_report, type migration_report } from './migration_report.js';
import { write_migration_report as write_named } from './migration_report.js';

const report = (): migration_report => ({
    source_path: '/src/old.json',
    destination_path: '/dst/new.db',
    source_format: 'json',
    started_at: 1,
    completed_at: 2,
    imported_nodes: 0,
    imported_node_ids: [],
    imported_edges: 0,
    imported_edge_ids: [],
    created_worlds: 0,
    created_world_ids: [],
    created_entities: 0,
    created_entity_ids: [],
    detected_duplicates: [],
    contradictions_found: 0,
    skipped_records: [],
    errors: [],
    benchmark_result: { passed: true, checks: [] },
});

test('write_migration_report creates parent dirs and writes pretty JSON', () => {
    const root = mkdtempSync(join(tmpdir(), 'longmemory-mig-report-'));
    try {
        const target = join(root, 'nested', 'dir', 'report.json');
        const written = write_migration_report(report(), target);
        assert.equal(written, target);
        const parsed = JSON.parse(readFileSync(target, 'utf8')) as migration_report;
        assert.equal(parsed.source_path, '/src/old.json');
        assert.equal(parsed.benchmark_result.passed, true);
        assert.equal(write_named, write_migration_report);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});
