/*
*      __                      __  ___
*     / /   ____  ____  ____ _/  |/  /__  ____ ___  ____  _______  __
*    / /   / __ `/ __ `/ __ `/ /|_/ / _ \/ __ `__ \/ __ \/ ___/ / / /
*   / /___/ /_/ / / / / /_/ / /  / /  __/ / / / / / /_/ / /  / /_/ /
*  /_____/\____/_/ /_/\__, /_/  /_/\___/_/ /_/ /_/ /____/_/   \__, /
                     /____/                                 /____/
*
*  cavira oss (c) 2026  -  nullure (c) 2026
*  ----------------------------------------------------------
*  file  : src/cli/context/types.ts
*  usage : implements the LongMemory types component
*/


import type { cli_colors } from '../theme/colors.js';
import type { parsed_cli } from './config_loader.js';

export type cli_io = { stdout(value: string): void; stderr(value: string): void; terminal?: boolean };
export type cli_command = (context: cli_context) => Promise<void>;

export type cli_context = {
    args: parsed_cli; env: NodeJS.ProcessEnv; io: cli_io; cwd: string; db_path: string; control_db_path: string; project_id: string;
    project_name: string; user_id: string; json: boolean; human: boolean; color: boolean; colors: cli_colors;
    silent: boolean; interactive: boolean; token_budget: number; dry_run: boolean; terminal_width: number; is_tty: boolean;
    pretty: boolean; compact: boolean; debug: boolean; jsonl: boolean; exit_code: number;
};
