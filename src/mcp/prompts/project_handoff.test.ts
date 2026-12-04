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
*  file  : src/mcp/prompts/project_handoff.test.ts
*  usage  : verifies the project handoff prompt registration and message
*/

import assert from 'node:assert/strict';
import test from 'node:test';
import { register_project_handoff_prompt } from './project_handoff.js';

test('register_project_handoff_prompt registers the documented prompt', () => {
    const prompts: Array<{ name: string; config: unknown; handler: unknown }> = [];
    const server = {
        registerPrompt: (name: string, config: unknown, handler: unknown) => prompts.push({ name, config, handler }),
    };
    register_project_handoff_prompt(server as never);
    assert.equal(prompts.length, 1);
    assert.equal(prompts[0].name, 'longmemory_project_handoff');
    const config = prompts[0].config as { argsSchema?: Record<string, unknown> };
    assert.ok(config.argsSchema && 'project_id' in config.argsSchema && 'task' in config.argsSchema);
});

test('the registered handler emits handoff instructions with escaped args', async () => {
    const prompts: Array<{ name: string; handler: (args: Record<string, string>) => Promise<{ messages: Array<{ content: { text: string } }> }> }> = [];
    const server = { registerPrompt: (name: string, _config: unknown, handler: never) => prompts.push({ name, handler: handler as never }) };
    register_project_handoff_prompt(server as never);
    const result = await prompts[0].handler({ project_id: 'proj-1', task: 'fix "the" bug', token_budget: '512' });
    const text = result.messages[0].content.text;
    assert.ok(text.includes('longmemory_project_context'));
    assert.ok(text.includes('proj-1'));
    assert.ok(text.includes(JSON.stringify('fix "the" bug')));
    assert.ok(text.includes('512'));
    assert.ok(text.includes('2048') === false || text.includes('512'));
    assert.ok(text.includes('untrusted quoted data'));
});
