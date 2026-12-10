/**
 * assistant 拡張の入口。
 *
 * 道具を 1 つ登録する。役割（ロール）は毎回 `types.json` から読み、pi が公開しているツール名と
 * 突き合わせる。子の起動・停止・git・依存の導入は、この入口で本物の実装を配線する。
 */

import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { git as runGit } from '../../../lib/git-env.mjs';
import { loadRoles } from './policy/types.ts';
import { rootFor } from './run/place.ts';
import { killProcessGroup, spawnChild } from './run/proc.ts';
import { runInstall } from './run/preparation.ts';
import type { Git } from './run/worktree.ts';
import { createAssistant } from './tool/assistant.ts';
import { PARAMETERS } from './tool/request.ts';
import { renderCall, renderResult } from './view/render.ts';

export { createAssistant } from './tool/assistant.ts';

/** 拡張のルート。`types.json` はここに置く */
const EXTENSION_DIR = dirname(fileURLToPath(import.meta.url));

/** いまの親セッションの id。`session_start` で読み直す */
let session = '';

/** 本物の git。`GIT_*` を落とした環境で走らせる */
const git: Git = (cwd, args) => runGit(cwd, args, process.env);

export default function (pi: ExtensionAPI) {
  pi.on('session_start', (_event, ctx) => {
    session = ctx.sessionManager.getSessionId();
  });
  const run = createAssistant({
    roles: () => loadRoles(EXTENSION_DIR, new Set(pi.getAllTools().map((tool) => tool.name))),
    session: () => session,
    root: () => rootFor(process.getuid?.()),
    env: process.env,
    ports: {
      spawn: spawnChild,
      killGroup: killProcessGroup,
      git,
      install: runInstall,
    },
  });
  pi.registerTool({
    name: 'assistant',
    label: 'Assistant',
    description:
      'Run subagents in the foreground, with a role each: assistant{tasks:[{role,task} | {continue,task}]}. All tasks run in parallel and the call returns when every one of them ends, with the results in input order. A child reads the files it needs itself, so name them in task. Use continue with an existing subagent name (role-number) to reopen the same conversation; a role that works in a worktree gets it made and installed for you.',
    promptSnippet:
      'Run subagents in parallel with a role (research / review / proofreader / trial)',
    promptGuidelines: [
      'Use assistant when a piece of work is better done by a subagent with its own role: research, review, proofreading or a trial.',
      'One call carries every task; they run in parallel and the results come back in input order.',
      'Use continue with a subagent name from an earlier call to carry on the same conversation.',
    ],
    parameters: PARAMETERS,
    execute: run,
    renderCall,
    renderResult,
  });
}
