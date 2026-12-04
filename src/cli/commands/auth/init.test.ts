/*
*      __                      __  ___
*     / /   ____  ____  ____ _/  |/  /__  ____ ___  ____  _______  __
*    / /   / __ `/ __ `/ __ `/ /|_/ / _ / __ `__ / __ / ___/ / / /
*   / /___/ /_/ / / / / /_/ / /  / /  __/ / / / / / /_/ / /  / /_/ /
*  /_____/\____/_/ /_/\__, /_/  /_/\___/_/ /_/ /_/\____/_/   \__, /
*                      /____/                                 /____/
*
*  cavira oss (c) 2026  -  nullure (c) 2026
*  ----------------------------------------------------------
*  file  : src/cli/commands/auth/init.test.ts
*  usage  : verifies auth:init --write-token keeps the secret out of stdout
*/

import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { run_cli_app } from '../../cli_app.js';
import { auth_init_command } from './init.js';

test('auth_init_command is a cli_command handler', () => {
    assert.equal(typeof auth_init_command, 'function');
});

test('auth:init --write-token writes a 0600 file and never prints the token', async () => {
    const root = mkdtempSync(join(tmpdir(), 'longmemory-auth-init-'));
    const token_path = join(root, 'tokens', 'initial');
    const output: string[] = [];
    const errors: string[] = [];
    try {
        const exit_code = await run_cli_app(
            ['auth:init', '--user', 'carol', '--write-token', token_path, '--control-db', join(root, 'control.db'), '--db', join(root, 'project.db'), '--json'],
            { HOME: root, NO_COLOR: '1' },
            { stdout: (value: string) => output.push(value), stderr: (value: string) => errors.push(value), terminal: false },
        );
        assert.equal(exit_code, 0, errors.join('\n'));
        const body = JSON.parse(output.join('\n').trim() || errors.join('\n').trim()) as {
            ok?: boolean; token?: string; token_file?: string;
        };
        assert.equal(body.ok, true);
        assert.equal(body.token, undefined, 'the token must not appear in the JSON result');
        assert.equal(body.token_file, token_path);
        const secret = readFileSync(token_path, 'utf8').trim();
        assert.ok(secret.length > 0);
        assert.equal(statSync(token_path).mode & 0o777, 0o600);
        assert.ok(!output.join('\n').includes(secret), 'the token must not appear in stdout');
        assert.ok(!errors.join('\n').includes(secret), 'the token must not appear in stderr');
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});
