/**
 * テストが使うロールのテンプレート、偽の pi、実行の一式。
 *
 * `assistant.json` の 1 つのロールと同じ形を、テストで作りやすい既定値つきで返す。
 * 実行の一式は公開入口 `wire` で組み立て、登録された道具から操作する。
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tempDir } from '../../../tooling/test-support/temp-dir.fixture.ts';
import { createFakeSpawn, type FakeChild } from './child-process.fixture.ts';
import { wire, type PiPort, type SessionContext } from './index.ts';
import type { Role } from './policy/types.ts';
import { writeLock, type LockRecord } from './run/lock.ts';
import { ensurePlace, placeFor, projectKey, worktreePath, type Place } from './run/place.ts';
import type { KillGroup, Spawn, SpawnOptions } from './run/proc.ts';
import type { InstallRunner } from './run/preparation.ts';
import type { AssistantGit } from './run/worktree.ts';
import type { AssistantPorts, AssistantTool } from './tool/assistant.ts';

/** このプロジェクトのロールが使うツール。pi が公開している名前として渡す */
export const AVAILABLE: ReadonlySet<string> = new Set([
  'read',
  'ls',
  'find',
  'grep',
  'edit',
  'write',
  'bash',
  'web_search',
  'fetch_content',
  'get_search_content',
]);

/** 変えたい所だけ渡して、ロールを 1 つ作る */
export function aRole(overrides: Partial<Role> = {}): Role {
  return {
    name: 'trial',
    models: ['provider/model'],
    tools: ['read', 'edit', 'bash'],
    worktree: true,
    paths: [],
    bash: [],
    limits: { turns: 40, output: 60000 },
    ...overrides,
  };
}

/** 偽の pi。登録されたものと、セッションのハンドラを覚える */
interface FakePort {
  readonly port: PiPort;
  readonly starts: readonly ((event: { readonly reason: string }, ctx: SessionContext) => void)[];
  readonly shutdowns: readonly ((event: { readonly reason: string }) => Promise<void> | void)[];
  readonly tools: readonly unknown[];
}

/** 偽の pi を作る */
function aPort(): FakePort {
  const starts: ((event: { readonly reason: string }, ctx: SessionContext) => void)[] = [];
  const shutdowns: ((event: { readonly reason: string }) => Promise<void> | void)[] = [];
  const tools: unknown[] = [];
  return {
    port: {
      onSessionStart: (handler) => {
        starts.push(handler);
      },
      onSessionShutdown: (handler) => {
        shutdowns.push(handler);
      },
      registerTool: (tool) => {
        tools.push(tool);
      },
    },
    starts,
    shutdowns,
    tools,
  };
}

/** 登録された assistant の道具か */
function isAssistantTool(value: unknown): value is { readonly execute: AssistantTool } {
  return (
    typeof value === 'object' &&
    value !== null &&
    'execute' in value &&
    typeof value.execute === 'function'
  );
}

/** 親セッションの文脈 */
function aContext(cwd: string, id: string): SessionContext {
  return { cwd, sessionManager: { getSessionId: () => id } };
}

/** 子の出力から本文を取り出す */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function textOf(result: unknown): string {
  if (!isRecord(result) || !Array.isArray(result.content)) {
    return '';
  }
  for (const part of result.content) {
    if (isRecord(part) && part.type === 'text' && typeof part.text === 'string') {
      return part.text;
    }
  }
  return '';
}

/** 子の 1 体目。いなければ例外 */
export function first(children: readonly FakeChild[]): FakeChild {
  const found = children[0];
  if (found === undefined) {
    throw new Error('no child was started');
  }
  return found;
}

/** 子に 1 イベントを流す */
export function send(child: FakeChild, event: unknown): void {
  child.stdout.emit('data', Buffer.from(`${JSON.stringify(event)}\n`));
}

/** 子を終わらせる */
export function close(child: FakeChild, code: number | null): void {
  child.emit('close', code);
}

/** assistant のメッセージが終わったイベント */
export function messageEnd(text: string, stopReason = 'end', output = 1): unknown {
  return {
    type: 'message_end',
    message: {
      role: 'assistant',
      content: [{ type: 'text', text }],
      usage: { output },
      stopReason,
    },
  };
}

/** 起動引数のうち、`--extension` で渡したパス */
export function extensionsOf(args: readonly string[]): string[] {
  return args.flatMap((arg, index) => (arg === '--extension' ? [args[index + 1] ?? ''] : []));
}

/** 4 つの Git 操作をテスト向けの既定値で返す */
export function aGit(overrides: Partial<AssistantGit> = {}): AssistantGit {
  return {
    topLevel: () => ({ kind: 'unknown', reason: 'not a git repository' }),
    createWorktree: () => ({ kind: 'created' }),
    listWorktrees: () => ({ kind: 'listed', paths: [] }),
    removeWorktree: () => ({ kind: 'removed' }),
    ...overrides,
  };
}

/** 実行の一式を作る材料 */
export interface RigOptions {
  readonly roles?: readonly Role[];
  readonly rolesOf?: () => readonly Role[];
  readonly install?: InstallRunner;
  readonly git?: Partial<AssistantGit>;
  readonly repo?: string;
  readonly pathless?: () => ReadonlySet<string>;
  readonly alive?: (pid: number) => boolean;
  readonly pid?: number;
  readonly now?: () => number;
  readonly session?: string;
  readonly autoStart?: boolean;
  readonly env?: NodeJS.ProcessEnv;
  readonly killGroup?: KillGroup;
}

/** 実行に渡す一式 */
export interface Rig {
  readonly run: AssistantTool;
  readonly children: readonly FakeChild[];
  readonly calls: readonly (readonly string[])[];
  readonly installs: readonly { readonly cwd: string; readonly children: number }[];
  readonly repo: string;
  readonly root: string;
  readonly place: Place;
  readonly start: (reason?: string) => void;
  readonly shutdown: (reason?: string) => Promise<void>;
}

const spawnOptionsByRig = new WeakMap<object, readonly SpawnOptions[]>();

/** 偽の起動・git・インストールで、公開入口から実行の一式を組み立てる */
export function aRig(options: RigOptions = {}): Rig {
  const root = tempDir();
  const repo = options.repo ?? tempDir();
  const session = options.session ?? 'session-1';
  const fake = createFakeSpawn();
  const calls: string[][] = [];
  const spawns: SpawnOptions[] = [];
  const spawn: Spawn = (command, args, spawnOptions) => {
    calls.push([...args]);
    spawns.push(spawnOptions);
    const sessionAt = args.indexOf('--session');
    const sessionPath = sessionAt >= 0 ? args[sessionAt + 1] : undefined;
    if (sessionPath !== undefined) {
      writeFileSync(sessionPath, '');
    }
    return fake.spawn(command, args, spawnOptions);
  };
  const git: AssistantGit = aGit({
    topLevel: () => ({ kind: 'found', path: repo }),
    ...options.git,
  });
  const roles = options.roles ?? [aRole({ name: 'review', worktree: false })];
  const rolesOf = options.rolesOf ?? (() => roles);
  const installs: { readonly cwd: string; readonly children: number }[] = [];
  const installBase = options.install ?? (() => Promise.resolve({ kind: 'ok' as const }));
  const ports: AssistantPorts = {
    spawn,
    killGroup: options.killGroup ?? (() => {}),
    git,
    install: (cwd, signal) => {
      installs.push({ cwd, children: fake.children.length });
      return installBase(cwd, signal);
    },
  };
  const fakePort = aPort();
  wire(fakePort.port, {
    roles: rolesOf,
    pathless: options.pathless ?? (() => new Set()),
    root: () => root,
    env: options.env ?? {},
    pid: options.pid ?? process.pid,
    now: options.now ?? (() => 1),
    alive: options.alive ?? (() => true),
    ports,
  });
  const tool = fakePort.tools[0];
  if (!isAssistantTool(tool)) {
    throw new Error('assistant tool was not registered');
  }
  const start = (reason = 'startup'): void => {
    for (const handler of fakePort.starts) {
      handler({ reason }, aContext(repo, session));
    }
  };
  const shutdown = async (reason = 'quit'): Promise<void> => {
    await Promise.all(fakePort.shutdowns.map(async (handler) => handler({ reason })));
  };
  if (options.autoStart !== false) {
    start('startup');
  }
  const rig: Rig = {
    run: tool.execute,
    children: fake.children,
    calls,
    installs,
    repo,
    root,
    place: placeFor(root, projectKey(repo), session),
    start,
    shutdown,
  };
  spawnOptionsByRig.set(rig, spawns);
  return rig;
}

/** 型の合わない生の入力を、登録された道具へそのまま渡す */
export async function runRaw(rig: Rig, params: unknown, callId = 'call-1'): Promise<unknown> {
  return await Reflect.apply(rig.run, undefined, [
    callId,
    params,
    undefined,
    undefined,
    { cwd: rig.repo },
  ]);
}

/** 起動した子の 1 つ分 */
export interface Started {
  readonly child: FakeChild;
  readonly args: readonly string[];
  readonly env: NodeJS.ProcessEnv;
  readonly cwd: string;
}

/** 起動順の位置から子を取り出す */
export function launchAt(rig: Rig, index: number): Started {
  const args = rig.calls[index];
  const child = rig.children[index];
  const spawnOptions = spawnOptionsByRig.get(rig)?.[index];
  if (args === undefined || child === undefined || spawnOptions === undefined) {
    throw new Error(`child ${index} was not started`);
  }
  return { child, args, env: spawnOptions.env, cwd: spawnOptions.cwd };
}

/** 名前から子を取り出す */
export function started(rig: Rig, name: string): Started {
  const index = rig.calls.findIndex((args) => args[args.indexOf('--name') + 1] === name);
  return launchAt(rig, index);
}

/** 過去の場所を作り、ロックと作業ディレクトリを置く */
export function seedPlace(
  root: string,
  project: string,
  session: string,
  lock?: LockRecord | 'broken',
): Place {
  const place = placeFor(root, project, session);
  ensurePlace(place);
  if (lock === 'broken') {
    writeFileSync(join(place.dir, 'lock.json'), '{');
  } else if (lock !== undefined) {
    writeLock(place.dir, lock);
  }
  const tree = worktreePath(place, 'review-01');
  mkdirSync(tree, { recursive: true });
  writeFileSync(join(tree, 'work.txt'), 'keep\n');
  return place;
}
