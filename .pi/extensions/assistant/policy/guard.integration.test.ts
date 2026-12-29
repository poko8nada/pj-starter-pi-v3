import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { discoverAndLoadExtensions } from '@earendil-works/pi-coding-agent';
import { tempDir } from '../../../../tooling/test-support/temp-dir.fixture.ts';
import { AVAILABLE, aRole } from '../assistant.fixture.ts';
import { pathlessOf } from '../index.ts';
import { childEnv } from '../run/subagent.ts';
import { loadRoles, type Role } from './types.ts';

const GUARD_FILE = fileURLToPath(new URL('./guard.ts', import.meta.url));

/** 子に公開される道具の定義。パスを取るかどうかの判定に使う */
const TOOL_DEFINITIONS = [
  { name: 'read', parameters: { type: 'object', properties: { path: {} } } },
  { name: 'edit', parameters: { type: 'object', properties: { path: {} } } },
  { name: 'bash', parameters: { type: 'object', properties: { command: {} } } },
  { name: 'web_search', parameters: { type: 'object', properties: { queries: {} } } },
];

/** Pi の道具定義から求めた、入力をパスに取らない道具 */
const PATHLESS = pathlessOf(TOOL_DEFINITIONS);

const POLICY_ROLE = aRole({
  name: 'tester',
  worktree: false,
  tools: ['read', 'edit', 'bash', 'web_search'],
  paths: ['allowed/**'],
  bash: ['git grep'],
});

/** 道具呼び出し 1 件 */
interface Call {
  readonly toolName: string;
  readonly input: unknown;
}

/** 偽の環境で読み込んだ guard 拡張の操作 */
interface Guard {
  readonly toolCall: (call: Call, cwd: string) => Promise<unknown>;
  readonly turnEnd: (turnIndex: number) => Promise<unknown>;
}

/** guard 拡張を、指定の環境変数で読み込む */
async function loadGuard(policy: string, turns = ''): Promise<Guard> {
  vi.stubEnv('ASSISTANT_POLICY', policy);
  vi.stubEnv('ASSISTANT_TURNS', turns);
  const loaded = await discoverAndLoadExtensions([GUARD_FILE], tempDir(), tempDir());
  if (loaded.errors.length > 0) {
    throw new Error(`guard failed to load: ${JSON.stringify(loaded.errors)}`);
  }
  const extension = loaded.extensions[0];
  if (extension === undefined) {
    throw new Error('guard was not loaded');
  }
  const toolCall = extension.handlers.get('tool_call')?.[0];
  const turnEnd = extension.handlers.get('turn_end')?.[0];
  if (toolCall === undefined || turnEnd === undefined) {
    throw new Error('guard handlers were not registered');
  }
  return {
    toolCall: async (call, cwd) => toolCall(call, { cwd }),
    turnEnd: async (turnIndex) => turnEnd({ turnIndex }),
  };
}

/** ロールから `childEnv` で組み立てた環境で guard を読み込む */
async function loadGuardFor(role: Role): Promise<Guard> {
  const env = childEnv(role, {}, PATHLESS);
  return await loadGuard(env.ASSISTANT_POLICY ?? '', env.ASSISTANT_TURNS ?? '');
}

/** 判定用のファイルツリーを作る */
function aRepo(): string {
  const dir = tempDir();
  mkdirSync(join(dir, 'allowed'), { recursive: true });
  mkdirSync(join(dir, 'outside'), { recursive: true });
  writeFileSync(join(dir, 'allowed/ok.md'), 'ok\n');
  writeFileSync(join(dir, 'outside/a.txt'), 'outside\n');
  writeFileSync(join(dir, '.env'), 'TOKEN=1\n');
  writeFileSync(join(dir, '.envrc'), 'export X=1\n');
  writeFileSync(join(dir, 'outside/cert.pem'), 'PEM\n');
  writeFileSync(join(dir, 'outside/cert.key'), 'KEY\n');
  // 通常名のリンクが秘密ファイルを指す
  symlinkSync(join(dir, 'outside/cert.pem'), join(dir, 'allowed/link.md'));
  // 表記は許可の内側、解決後は外側
  symlinkSync(join(dir, 'outside/a.txt'), join(dir, 'allowed/escape.md'));
  // 解決できないパス
  symlinkSync('loop', join(dir, 'allowed/loop'));
  return dir;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 拒否の理由。拒否されていなければ undefined */
function blockReason(result: unknown): string | undefined {
  if (!isRecord(result) || result.block !== true || typeof result.reason !== 'string') {
    return undefined;
  }
  return result.reason;
}

/** 拒否されることを確かめ、理由を返す */
function blockedReason(result: unknown, label: string): string {
  const reason = blockReason(result);
  expect(reason, label).toBeTypeOf('string');
  if (reason === undefined) {
    throw new Error(`${label}: not blocked`);
  }
  expect(reason.length, label).toBeGreaterThan(0);
  return reason;
}

/** 促しの内容。促しでなければ undefined */
function nudgeContent(result: unknown): string | undefined {
  if (!isRecord(result) || !Array.isArray(result.entries)) {
    return undefined;
  }
  const first: unknown = result.entries[0];
  if (!isRecord(first) || first.type !== 'custom_message' || typeof first.content !== 'string') {
    return undefined;
  }
  return first.content;
}

describe('子側ガードの道具呼び出し', () => {
  it('許可された操作を要求する → 編集・許可済みコマンド・読み取り・パス不要の道具が通る', async () => {
    const repo = aRepo();
    const guard = await loadGuardFor(POLICY_ROLE);
    const calls: readonly Call[] = [
      { toolName: 'edit', input: { path: 'allowed/ok.md' } },
      { toolName: 'bash', input: { command: 'git grep x' } },
      { toolName: 'read', input: { path: 'outside/a.txt' } },
      { toolName: 'web_search', input: { queries: ['x'] } },
    ];
    const results = await Promise.all(
      calls.map(async (call) => ({
        name: call.toolName,
        result: await guard.toolCall(call, repo),
      })),
    );
    for (const entry of results) {
      expect(entry.result, entry.name).toBeUndefined();
    }
  });

  it('許可外の操作を要求する → 理由付きで拒否する', async () => {
    const repo = aRepo();
    const guard = await loadGuardFor(POLICY_ROLE);
    const cases: readonly { readonly name: string; readonly call: Call }[] = [
      { name: '許可外への書き込み', call: { toolName: 'write', input: { path: 'outside/a.txt' } } },
      { name: '許可外のコマンド', call: { toolName: 'bash', input: { command: 'rm -rf /' } } },
      { name: '再委任', call: { toolName: 'assistant', input: { tasks: [] } } },
      {
        name: 'リンク解決後に許可外へ出る書き込み',
        call: { toolName: 'write', input: { path: 'allowed/escape.md' } },
      },
      {
        name: '解決できないパスへの書き込み',
        call: { toolName: 'write', input: { path: 'allowed/loop' } },
      },
    ];
    const results = await Promise.all(
      cases.map(async (entry) => ({
        name: entry.name,
        result: await guard.toolCall(entry.call, repo),
      })),
    );
    for (const entry of results) {
      blockedReason(entry.result, entry.name);
    }
  });

  it('秘密ファイルの読み書きや秘密ファイルを指すリンクを要求する → 秘密として拒否する', async () => {
    const repo = aRepo();
    const guard = await loadGuardFor(POLICY_ROLE);
    const cases: readonly {
      readonly name: string;
      readonly call: Call;
      readonly target: string;
    }[] = [
      { name: '.env を読む', call: { toolName: 'read', input: { path: '.env' } }, target: '.env' },
      { name: '.env に書く', call: { toolName: 'write', input: { path: '.env' } }, target: '.env' },
      {
        name: '.envrc を読む',
        call: { toolName: 'read', input: { path: '.envrc' } },
        target: '.envrc',
      },
      {
        name: '.envrc に書く',
        call: { toolName: 'write', input: { path: '.envrc' } },
        target: '.envrc',
      },
      {
        name: '*.pem を読む',
        call: { toolName: 'read', input: { path: 'outside/cert.pem' } },
        target: 'outside/cert.pem',
      },
      {
        name: '*.pem に書く',
        call: { toolName: 'write', input: { path: 'outside/cert.pem' } },
        target: 'outside/cert.pem',
      },
      {
        name: '*.key を読む',
        call: { toolName: 'read', input: { path: 'outside/cert.key' } },
        target: 'outside/cert.key',
      },
      {
        name: '*.key に書く',
        call: { toolName: 'write', input: { path: 'outside/cert.key' } },
        target: 'outside/cert.key',
      },
      {
        name: '通常名のリンクから秘密ファイルを読む',
        call: { toolName: 'read', input: { path: 'allowed/link.md' } },
        target: 'allowed/link.md',
      },
    ];
    const results = await Promise.all(
      cases.map(async (entry) => ({
        name: entry.name,
        target: entry.target,
        result: await guard.toolCall(entry.call, repo),
      })),
    );
    for (const entry of results) {
      const reason = blockedReason(entry.result, entry.name);
      expect(reason, entry.name).toContain(entry.target);
    }
  });

  it('入力が不正またはパスがない操作を要求する → 理由付きで拒否する', async () => {
    const repo = aRepo();
    const guard = await loadGuardFor(POLICY_ROLE);
    const cases: readonly { readonly name: string; readonly call: Call }[] = [
      { name: '入力がオブジェクトでない', call: { toolName: 'write', input: 'x' } },
      { name: 'パスが文字列でない', call: { toolName: 'write', input: { path: 42 } } },
      { name: '書く道具にパスがない', call: { toolName: 'write', input: {} } },
      { name: 'コマンドが文字列でない', call: { toolName: 'bash', input: { command: 42 } } },
      { name: '空のコマンド', call: { toolName: 'bash', input: { command: '   ' } } },
    ];
    const results = await Promise.all(
      cases.map(async (entry) => ({
        name: entry.name,
        result: await guard.toolCall(entry.call, repo),
      })),
    );
    for (const entry of results) {
      blockedReason(entry.result, entry.name);
    }
  });

  it('許可のパスと bash が空でも秘密保護と再委任禁止は残る → 該当する操作だけを拒否する', async () => {
    const repo = aRepo();
    const guard = await loadGuardFor(
      aRole({
        name: 'tester',
        worktree: false,
        tools: ['read', 'edit', 'bash', 'web_search'],
        paths: [],
        bash: [],
      }),
    );
    expect(
      await guard.toolCall({ toolName: 'write', input: { path: 'outside/a.txt' } }, repo),
    ).toBeUndefined();
    expect(
      await guard.toolCall({ toolName: 'bash', input: { command: 'rm -rf /' } }, repo),
    ).toBeUndefined();
    blockedReason(
      await guard.toolCall({ toolName: 'read', input: { path: '.env' } }, repo),
      '秘密の読み取り',
    );
    blockedReason(
      await guard.toolCall({ toolName: 'bash', input: { command: 'cat .env' } }, repo),
      '秘密を読むコマンド',
    );
    blockedReason(await guard.toolCall({ toolName: 'assistant', input: {} }, repo), '再委任');
  });

  it('許可を読めないとき → 書き込みと bash を拒否し、読み取りは通す', async () => {
    const repo = aRepo();
    const guard = await loadGuard('{');
    blockedReason(
      await guard.toolCall({ toolName: 'write', input: { path: 'allowed/ok.md' } }, repo),
      '書き込み',
    );
    blockedReason(
      await guard.toolCall({ toolName: 'bash', input: { command: 'git grep x' } }, repo),
      'bash',
    );
    expect(
      await guard.toolCall({ toolName: 'read', input: { path: 'outside/a.txt' } }, repo),
    ).toBeUndefined();
  });

  it('校正ロールの許可で日本語検査コマンドを要求する → 日本語検査だけを通す', async () => {
    const repo = aRepo();
    const configDir = fileURLToPath(new URL('../../../config', import.meta.url));
    const roles = loadRoles(configDir, AVAILABLE);
    const proofreader = roles.find((role) => role.name === 'proofreader');
    if (proofreader === undefined) {
      throw new Error('proofreader role is missing');
    }
    const guard = await loadGuardFor(proofreader);
    const allowed = {
      toolName: 'bash',
      input: { command: 'node tooling/checks/ja-check/index.ts README.md' },
    };
    expect(await guard.toolCall(allowed, repo)).toBeUndefined();
    blockedReason(
      await guard.toolCall({ toolName: 'bash', input: { command: 'rm -rf /' } }, repo),
      '許可外のコマンド',
    );
  });
});

describe('残り 1 ターンの促し', () => {
  it('上限 3 で残り 1 ターンになる → 1 度だけ報告を促して続行し、2 度目は促さない', async () => {
    const guard = await loadGuardFor(
      aRole({ name: 'tester', worktree: false, limits: { turns: 3, output: 60000 } }),
    );
    expect(await guard.turnEnd(0)).toEqual({});
    const first = await guard.turnEnd(1);
    expect(first).toMatchObject({ continue: true });
    const content = nudgeContent(first);
    expect(content).toContain('分かったこと');
    expect(content).toContain('やったこと');
    expect(content).toContain('終わっていない');
    expect(content).toContain('報告');
    expect(await guard.turnEnd(2)).toEqual({});
  });

  it('上限 2 で 0 ターン目から残り 1 ターンになる → 1 度だけ促して続行する', async () => {
    const guard = await loadGuardFor(
      aRole({ name: 'tester', worktree: false, limits: { turns: 2, output: 60000 } }),
    );
    const first = await guard.turnEnd(0);
    expect(first).toMatchObject({ continue: true });
    expect(await guard.turnEnd(1)).toEqual({});
  });

  it.each([
    { name: '上限が 1', turns: '1' },
    { name: '上限が 0', turns: '0' },
    { name: '上限が整数でない', turns: 'many' },
    { name: '上限が未指定', turns: '' },
  ])('$name → 促さない', async ({ turns }) => {
    const guard = await loadGuard('', turns);
    expect(await guard.turnEnd(0)).toEqual({});
    expect(await guard.turnEnd(10)).toEqual({});
  });
});
