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
*  file  : src/cli/index.test.ts
*  usage  : verifies the bin entrypoint exports the CLI runner safely
*/

import assert from 'node:assert/strict';
import test from 'node:test';
import { run_cli, run_cli_app } from './index.js';

test('index re-exports the CLI app runner', () => {
    assert.equal(typeof run_cli_app, 'function');
    assert.equal(run_cli, run_cli_app);
});
