import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { createFakeSpawn, type FakeChild } from './child-process.fixture.ts';
import { tempDir } from '../../../tooling/test-support/temp-dir.fixture.ts';
import { gitRepo } from '../../../tooling/test-support/git-repo.fixture.ts';
import assistantExtension, {
  createAssistant,
  pathlessOf,
  wire,
  type AssistantExtensionApi,
  type PiPort,
  type SessionContext,
} from './index.ts';
import { AVAILABLE, aRole } from './assistant.fixture.ts';
import { conversationFile, ensurePlace, placeFor, projectKey, worktreePath } from './run/place.ts';
import { writeLock } from './run/lock.ts';
import type { Spawn, SpawnOptions } from './run/proc.ts';
import type { InstallRunner } from './run/preparation.ts';
import type { AssistantGit } from './run/worktree.ts';
import { configDirOf, loadRoles, type Role } from './policy/types.ts';
import { judgeToolCall, parseLimits } from './policy/access.ts';
import type { AssistantDetails, AssistantTool } from './tool/assistant.ts';

/** 1 回分の道具の戻り値から本文を取る。取れなければ空 */
function textOf(result: { readonly content: readonly { readonly type: string }[] }): string {
  for (const part of result.content) {
    if (part.type === 'text') {
      return 'text' in part && typeof part.text === 'string' ? part.text : '';
    }
  }
  return '';
}

/** 子の 1 体目。いなければ例外 */
function first(children: readonly FakeChild[]): FakeChild {
  const found = children[0];
  if (found === undefined) {
    throw new Error('no child was started');
  }
  return found;
}

/** 子に 1 イベントを流す */
function send(child: FakeChild, event: unknown): void {
  child.stdout.emit('data', Buffer.from(`${JSON.stringify(event)}\n`));
}

/** 子を終わらせる */
function close(child: FakeChild, code: number | null): void {
  child.emit('close', code);
}

/** assistant のメッセージが終わったイベント */
function messageEnd(text: string, stopReason = 'end', output = 1): unknown {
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

/** 中断されるまで終わらないインストール。準備中の中断を見る */
const pendingInstall: InstallRunner = (_cwd, signal) => {
  if (signal === undefined) {
    // テストの外から呼ばれてもハングせず、拒否する
    return Promise.reject(new Error('the install needs an abort signal'));
  }
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve({ kind: 'aborted' });
      return;
    }
    signal.addEventListener('abort', () => {
      resolve({ kind: 'aborted' });
    });
  });
};

/** 実行に渡す一式 */
interface Rig {
  readonly run: AssistantTool;
  readonly children: FakeChild[];
  readonly calls: string[][];
  readonly spawns: SpawnOptions[];
  readonly repo: string;
  readonly root: string;
  readonly roles: readonly Role[];
  readonly ports: Parameters<typeof wire>[1]['ports'];
  readonly place: ReturnType<typeof placeFor>;
}

/** 偽の pi。セッションのイベントを覚える */
function aPort(): {
  readonly port: PiPort;
  readonly starts: ((event: { readonly reason: string }, ctx: SessionContext) => void)[];
  readonly shutdowns: ((event: { readonly reason: string }) => Promise<void> | void)[];
  readonly tools: readonly unknown[];
} {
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

/** 登録された assistant の道具か。配線が登録するのはこの道具だけである */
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

/** 偽の起動・git・インストールで、ツールを 1 つ組み立てる */
function aRig(
  options: {
    readonly roles?: readonly Role[];
    readonly rolesOf?: () => readonly Role[];
    readonly install?: InstallRunner;
    readonly git?: AssistantGit;
    readonly repo?: string;
    readonly pathless?: () => ReadonlySet<string>;
  } = {},
): Rig {
  const root = tempDir();
  const repo = options.repo ?? tempDir();
  const fake = createFakeSpawn();
  const calls: string[][] = [];
  const spawns: SpawnOptions[] = [];
  const spawn: Spawn = (command, args, spawnOptions) => {
    calls.push([...args]);
    spawns.push(spawnOptions);
    return fake.spawn(command, args, spawnOptions);
  };
  const git: AssistantGit = options.git ?? {
    topLevel: () => ({ kind: 'found', path: repo }),
    createWorktree: () => ({ kind: 'created' }),
    listWorktrees: () => ({ kind: 'listed', paths: [] }),
    removeWorktree: () => ({ kind: 'removed' }),
  };
  const roles = options.roles ?? [aRole({ name: 'review', worktree: false })];
  const rolesOf = options.rolesOf ?? (() => roles);
  const ports = {
    spawn,
    killGroup: () => {
      // 記録は要らない。止めたことは子の killed で見る
    },
    git,
    install: options.install ?? (() => Promise.resolve({ kind: 'ok' })),
  };
  const run = createAssistant({
    roles: rolesOf,
    pathless: options.pathless ?? (() => new Set()),
    session: () => 'session-1',
    root: () => root,
    env: {},
    ports,
  });
  return {
    run,
    children: fake.children,
    calls,
    spawns,
    repo,
    root,
    roles,
    ports,
    place: placeFor(root, projectKey(repo), 'session-1'),
  };
}

/** 1 件走らせて、子に渡った引数を返す */
async function launched(rig: Rig, role = 'review', callId = 'call-1'): Promise<readonly string[]> {
  const index = rig.calls.length;
  const done = rig.run(callId, { tasks: [{ role, task: 'x' }] }, undefined, undefined, {
    cwd: rig.repo,
  });
  await vi.waitFor(() => {
    expect(rig.children.length).toBeGreaterThan(index);
  });
  const child = rig.children[index];
  if (child === undefined) {
    throw new Error('no child was started');
  }
  close(child, 0);
  await done;
  return rig.calls[index] ?? [];
}

/** 起動引数のうち、`--extension` で渡したパス */
function extensionsOf(args: readonly string[]): string[] {
  return args.flatMap((arg, index) => (arg === '--extension' ? [args[index + 1] ?? ''] : []));
}

describe('子の起動引数', () => {
  it('(happy) 子の起動はプロジェクトの信頼を拒む', async () => {
    expect(await launched(aRig())).toContain('--no-approve');
  });

  it('(happy) 子の起動は拡張の発見を止めない', async () => {
    expect(await launched(aRig())).not.toContain('--no-extensions');
  });

  it('(error) 子はプロジェクトのスキルを読み込まない', async () => {
    expect(await launched(aRig())).toContain('--no-skills');
  });

  it('(error) 子は MCP を読み込まない', async () => {
    expect(await launched(aRig())).toContain('--no-mcp');
  });

  it('(happy) 子の会話はその子のファイルを指す', async () => {
    const rig = aRig();
    const args = await launched(rig);
    expect(args[args.indexOf('--session') + 1]).toBe(conversationFile(rig.place, 'review-01'));
  });

  it('(happy) 拡張の配置先と作業ディレクトリに異なるロール設定がある → 読み込んだ拡張側のロールが許可したツールだけが子に渡る', async () => {
    const extensionRoot = tempDir();
    const extensionModuleDir = join(extensionRoot, '.pi', 'extensions', 'assistant');
    const extensionConfigDir = configDirOf(extensionModuleDir);
    mkdirSync(extensionConfigDir, { recursive: true });
    writeFileSync(
      join(extensionConfigDir, 'assistant.json'),
      JSON.stringify({
        types: [aRole({ name: 'research', tools: ['read', 'grep'], worktree: false })],
      }),
    );
    const roles = loadRoles(extensionConfigDir, AVAILABLE);
    const rig = aRig({ roles });
    mkdirSync(join(rig.repo, '.pi', 'config'), { recursive: true });
    writeFileSync(join(rig.repo, '.pi', 'config', 'assistant.json'), '{');
    const args = await launched(rig, 'research');
    expect(args[args.indexOf('--tools') + 1]).toBe('read,grep');

    const tools = [...AVAILABLE].map((name) => ({
      name,
      parameters: { type: 'object', properties: {} },
    }));
    const registered: unknown[] = [];
    const api: AssistantExtensionApi = {
      on: () => undefined,
      registerTool: (tool) => {
        registered.push(tool);
      },
      getAllTools: () => tools,
    };
    assistantExtension(api);
    const tool = registered[0];
    if (!isAssistantTool(tool)) {
      throw new Error('assistant tool was not registered');
    }
    const result = await tool.execute('call-1', { tasks: [] }, undefined, undefined, {
      cwd: rig.repo,
    });
    expect(result.isError).toBe(true);
  });

  it('(happy) 同じセッションの依頼間でロールの許可を変更した → 変更後の許可が子に渡る', async () => {
    let roles: readonly Role[] = [aRole({ name: 'research', tools: ['read'], worktree: false })];
    const rig = aRig({ rolesOf: () => roles });
    const firstArgs = await launched(rig, 'research', 'call-1');
    expect(firstArgs[firstArgs.indexOf('--tools') + 1]).toBe('read');
    roles = [aRole({ name: 'research', tools: ['read', 'grep'], worktree: false })];
    const secondArgs = await launched(rig, 'research', 'call-2');
    expect(secondArgs[secondArgs.indexOf('--tools') + 1]).toBe('read,grep');
  });

  it('(happy) worktreeを使う子と使わない子がいる → どちらの子にもガードが適用される', async () => {
    const withoutTree = await launched(
      aRig({ roles: [aRole({ name: 'review', worktree: false })] }),
      'review',
    );
    const withTree = await launched(
      aRig({ roles: [aRole({ name: 'review', worktree: true })] }),
      'review',
    );
    expect(extensionsOf(withoutTree).some((path) => path.endsWith('policy/guard.ts'))).toBe(true);
    expect(extensionsOf(withTree).some((path) => path.endsWith('policy/guard.ts'))).toBe(true);
  });

  it('(boundary) 専用worktreeの利用条件だけが異なる → worktreeを使う子だけにquality-gateの公開入口が明示される', async () => {
    const withoutTree = await launched(
      aRig({ roles: [aRole({ name: 'review', worktree: false })] }),
      'review',
    );
    const withTree = await launched(
      aRig({ roles: [aRole({ name: 'review', worktree: true })] }),
      'review',
    );
    expect(extensionsOf(withoutTree).some((path) => path.endsWith('quality-gate/index.ts'))).toBe(
      false,
    );
    expect(extensionsOf(withTree).some((path) => path.endsWith('quality-gate/index.ts'))).toBe(
      true,
    );
  });

  it('(happy) 書き込み先のない review の bash 許可が子のガードに届く', async () => {
    const roles = loadRoles(fileURLToPath(new URL('../../config', import.meta.url)), AVAILABLE);
    const rig = aRig({ roles });
    await launched(rig, 'review');
    expect(parseLimits(rig.spawns[0]?.env.ASSISTANT_POLICY)).toMatchObject({
      state: 'set',
      paths: [],
      bash: ['git diff', 'git status', 'git log'],
    });
  });

  it('(happy) 実際の校正担当に指定ファイルの日本語検査コマンドを渡す → 子のガードが移管後の検査コマンドを許可する', async () => {
    const roles = loadRoles(fileURLToPath(new URL('../../config', import.meta.url)), AVAILABLE);
    const rig = aRig({ roles });
    await launched(rig, 'proofreader');
    const limits = parseLimits(rig.spawns[0]?.env.ASSISTANT_POLICY);
    expect(limits).toMatchObject({
      state: 'set',
      bash: ['node tooling/checks/ja-check/index.ts'],
    });
    const verdict = judgeToolCall(
      'bash',
      { command: 'node tooling/checks/ja-check/index.ts issue/records/10wip/261222_RST_05.md' },
      { cwd: rig.repo, limits, realpath: (value) => value },
    );
    expect(verdict).toEqual({ kind: 'allow' });
    const role = roles.find((entry) => entry.name === 'proofreader');
    expect(role?.role).toContain('node tooling/checks/ja-check/index.ts');
    expect(role?.role).toContain('tooling/config/ja-check.json');
  });
});

describe('パスを取らない道具', () => {
  it('(happy) 入力に path を持たない道具だけを選ぶ', () => {
    const tools = [
      { name: 'write', parameters: { type: 'object', properties: { path: {} } } },
      { name: 'web_search', parameters: { type: 'object', properties: { queries: {} } } },
    ];
    expect(pathlessOf(tools)).toEqual(new Set(['web_search']));
  });

  it('(happy) 親の候補にロール外のツールがある → 子の許可には共通するツールだけが載る', async () => {
    const rig = aRig({
      roles: [aRole({ name: 'review', worktree: false, tools: ['read', 'bash', 'web_search'] })],
      pathless: () => new Set(['bash', 'web_search', 'todo']),
    });
    await launched(rig);
    expect(parseLimits(rig.spawns[0]?.env.ASSISTANT_POLICY)).toMatchObject({
      state: 'set',
      pathless: ['bash', 'web_search'],
    });
  });
});

describe('専用ワークツリー', () => {
  it('(happy) 親に未コミット変更がある → 子は未コミット変更を含まない親のHEADの内容で開始する', async () => {
    const repo = gitRepo({ files: { 'note.txt': 'HEAD\n' }, commit: 'head' });
    writeFileSync(join(repo.dir, 'note.txt'), 'DIRTY\n');
    const rig = aRig({ repo: repo.dir, roles: [aRole({ name: 'trial' })], git: repo.git });
    const done = rig.run(
      'call-1',
      { tasks: [{ role: 'trial', task: 'x' }] },
      undefined,
      undefined,
      { cwd: repo.dir },
    );
    await vi.waitFor(() => {
      expect(rig.children.length).toBe(1);
    });
    close(first(rig.children), 0);
    await done;
    const worktree = worktreePath(rig.place, 'trial-01');
    expect(readFileSync(join(worktree, 'note.txt'), 'utf8')).toBe('HEAD\n');
  });
});

describe('進捗の更新', () => {
  it('(happy) 2 件目が終わる前に、1 件目の進捗が届く', async () => {
    const rig = aRig();
    const updates: AssistantDetails[] = [];
    const done = rig.run(
      'call-1',
      {
        tasks: [
          { role: 'review', task: 'a' },
          { role: 'review', task: 'b' },
        ],
      },
      undefined,
      (update) => {
        updates.push(update.details);
      },
      { cwd: rig.repo },
    );
    await vi.waitFor(() => {
      expect(rig.children.length).toBe(2);
    });
    send(first(rig.children), {
      type: 'tool_execution_start',
      toolName: 'read',
      args: { path: 'src/auth.ts' },
    });
    await vi.waitFor(() => {
      expect(updates.at(-1)?.tasks[0]?.activity).toBe('read src/auth.ts');
    });
    // 2 件目はまだ閉じていない。1 件目の進捗が先に届いたことが、これで分かる
    expect(rig.children.length).toBe(2);
    close(first(rig.children), 0);
    close(rig.children[1] ?? first(rig.children), 0);
    await done;
  });
});

describe('結果の返却', () => {
  it('(happy) 2 件目が先に終わっても、結果は依頼順に並ぶ', async () => {
    const rig = aRig();
    const done = rig.run(
      'call-1',
      {
        tasks: [
          { role: 'review', task: 'first' },
          { role: 'review', task: 'second' },
        ],
      },
      undefined,
      undefined,
      { cwd: rig.repo },
    );
    await vi.waitFor(() => {
      expect(rig.children.length).toBe(2);
    });
    const [one, two] = rig.children;
    if (one === undefined || two === undefined) {
      throw new Error('two children were not started');
    }
    send(two, messageEnd('the second answer'));
    send(one, messageEnd('the first answer'));
    close(two, 0);
    close(one, 0);
    const result = await done;
    expect(result.details.tasks.map((row) => [row.name, row.text.trim()])).toEqual([
      ['review-01', 'the first answer'],
      ['review-02', 'the second answer'],
    ]);
  });

  it('(error) 並列実行で一方の終了コードだけが異常 → もう一方の回答を含む結果が返る', async () => {
    const rig = aRig();
    const done = rig.run(
      'call-1',
      {
        tasks: [
          { role: 'review', task: 'first' },
          { role: 'review', task: 'second' },
        ],
      },
      undefined,
      undefined,
      { cwd: rig.repo },
    );
    await vi.waitFor(() => {
      expect(rig.children.length).toBe(2);
    });
    const [one, two] = rig.children;
    if (one === undefined || two === undefined) {
      throw new Error('two children were not started');
    }
    send(two, messageEnd('the second answer'));
    close(two, 0);
    // 子はエラーを報告しない。終了コードだけが異常である
    send(one, messageEnd('the first answer'));
    close(one, 1);
    const result = await done;
    expect(textOf(result)).toContain('the second answer');
    expect(result.details.tasks.map((row) => [row.name, row.state])).toEqual([
      ['review-01', 'failed'],
      ['review-02', 'done'],
    ]);
  });

  it.each([
    {
      name: 'ターン数',
      limits: { turns: 1, output: 60000 },
      stopReason: 'turn limit reached (1)',
      drive: (child: FakeChild) => {
        send(child, messageEnd('before'));
        send(child, { type: 'turn_end', toolResults: [{ toolName: 'read' }] });
      },
    },
    {
      name: '出力量',
      limits: { turns: 5, output: 10 },
      stopReason: 'output token limit reached (10)',
      drive: (child: FakeChild) => {
        send(child, messageEnd('before', 'end', 11));
      },
    },
  ])(
    '(boundary) $name の上限に達した後に後着本文が届く → 正常終了でも失敗とし、上限の種類と停止時点の本文だけを返して別モデルで再実行しない',
    async ({ limits, stopReason, drive }) => {
      const rig = aRig({
        roles: [
          aRole({
            name: 'review',
            worktree: false,
            models: ['provider/first', 'provider/second'],
            limits,
          }),
        ],
      });
      const done = rig.run(
        'call-1',
        { tasks: [{ role: 'review', task: 'x' }] },
        undefined,
        undefined,
        { cwd: rig.repo },
      );
      await vi.waitFor(() => {
        expect(rig.children.length).toBe(1);
      });
      const child = first(rig.children);
      drive(child);
      await vi.waitFor(() => {
        expect(child.killed).toBe(true);
      });
      send(child, messageEnd('after'));
      close(child, 0);
      const result = await done;
      expect(result.details.tasks).toMatchObject([
        { name: 'review-01', state: 'failed', text: `${stopReason}\n\nbefore` },
      ]);
      expect(result.details.tasks[0]?.text).not.toContain('after');
      expect(rig.children).toHaveLength(1);
      expect(rig.calls.map((args) => args[args.indexOf('--model') + 1])).toEqual([
        'provider/first',
      ]);
    },
  );

  it('(boundary) 上限に達した時点で本文がない → 停止理由だけを返す', async () => {
    const rig = aRig({
      roles: [
        aRole({
          name: 'review',
          worktree: false,
          limits: { turns: 1, output: 60000 },
        }),
      ],
    });
    const done = rig.run(
      'call-1',
      { tasks: [{ role: 'review', task: 'x' }] },
      undefined,
      undefined,
      { cwd: rig.repo },
    );
    await vi.waitFor(() => {
      expect(rig.children.length).toBe(1);
    });
    const child = first(rig.children);
    send(child, messageEnd(''));
    send(child, { type: 'turn_end', toolResults: [{ toolName: 'read' }] });
    await vi.waitFor(() => {
      expect(child.killed).toBe(true);
    });
    close(child, 0);
    const result = await done;
    expect(result.details.tasks).toMatchObject([
      { name: 'review-01', state: 'failed', text: 'turn limit reached (1)' },
    ]);
  });
});

describe('モデルの切り替え', () => {
  it.each([
    {
      name: 'エラーイベント',
      fail: (child: FakeChild) => {
        send(child, messageEnd('the first model failed', 'error'));
        close(child, 1);
      },
    },
    {
      name: '非ゼロ終了だけ',
      fail: (child: FakeChild) => {
        send(child, messageEnd('the first model answered'));
        close(child, 1);
      },
    },
  ])('(error) 最初のモデルが作業前に$nameで失敗 → 次のモデルの回答が親に届く', async ({ fail }) => {
    const rig = aRig({
      roles: [
        aRole({ name: 'review', worktree: false, models: ['provider/first', 'provider/second'] }),
      ],
    });
    const done = rig.run(
      'call-1',
      { tasks: [{ role: 'review', task: 'x' }] },
      undefined,
      undefined,
      { cwd: rig.repo },
    );
    await vi.waitFor(() => {
      expect(rig.children.length).toBe(1);
    });
    // 1 件目はツールを使う前に失敗する
    fail(first(rig.children));
    await vi.waitFor(() => {
      expect(rig.children.length).toBe(2);
    });
    const second = rig.children[1];
    if (second === undefined) {
      throw new Error('the second model was not started');
    }
    send(second, messageEnd('the second answer'));
    close(second, 0);
    const result = await done;
    const models = rig.calls.map((args) => args[args.indexOf('--model') + 1]);
    expect(models).toEqual(['provider/first', 'provider/second']);
    expect(textOf(result)).toContain('the second answer');
  });

  it('(error) 作業前に全てのモデルが非ゼロ終了 → 候補を使い切り最後の失敗を返す', async () => {
    const rig = aRig({
      roles: [
        aRole({ name: 'review', worktree: false, models: ['provider/first', 'provider/second'] }),
      ],
    });
    const done = rig.run(
      'call-1',
      { tasks: [{ role: 'review', task: 'x' }] },
      undefined,
      undefined,
      { cwd: rig.repo },
    );
    await vi.waitFor(() => {
      expect(rig.children.length).toBe(1);
    });
    send(first(rig.children), messageEnd('first failed'));
    close(first(rig.children), 1);
    await vi.waitFor(() => {
      expect(rig.children.length).toBe(2);
    });
    const second = rig.children[1];
    if (second === undefined) {
      throw new Error('the second model was not started');
    }
    send(second, messageEnd('second failed'));
    close(second, 1);
    const result = await done;
    expect(rig.calls.map((args) => args[args.indexOf('--model') + 1])).toEqual([
      'provider/first',
      'provider/second',
    ]);
    expect(rig.children).toHaveLength(2);
    expect(result.details.tasks).toMatchObject([
      { name: 'review-01', state: 'failed', text: 'second failed' },
    ]);
  });
});

describe('中断', () => {
  it('(error) 実行中の子と準備中のインストールをまとめて止める', async () => {
    const rig = aRig({
      install: pendingInstall,
      roles: [aRole({ name: 'trial' }), aRole({ name: 'review', worktree: false })],
    });
    const controller = new AbortController();
    const done = rig.run(
      'call-1',
      {
        tasks: [
          { role: 'trial', task: 'a' },
          { role: 'review', task: 'b' },
        ],
      },
      controller.signal,
      undefined,
      { cwd: rig.repo },
    );
    await vi.waitFor(() => {
      expect(rig.children.length).toBe(1);
    });
    controller.abort();
    await vi.waitFor(() => {
      expect(first(rig.children).killed).toBe(true);
    });
    close(first(rig.children), null);
    const result = await done;
    expect(result.details.tasks.map((row) => row.state)).toEqual(['aborted', 'aborted']);
    // インストール中だった試作の子は、最後まで起動しない
    expect(rig.children.length).toBe(1);
  });
});

describe('親セッションの一時データ', () => {
  it('(error) 親セッションの終了 → そのセッションの一時データが残らない', async () => {
    const rig = aRig();
    const fake = aPort();
    wire(fake.port, {
      roles: () => rig.roles,
      root: () => rig.root,
      env: {},
      ports: rig.ports,
      pid: process.pid,
      now: () => 1,
      alive: () => true,
      pathless: () => new Set(),
    });
    const ctx = aContext(rig.repo, 'session-1');
    fake.starts[0]?.({ reason: 'startup' }, ctx);
    writeFileSync(conversationFile(rig.place, 'review-01'), '');
    ensurePlace(rig.place);
    await fake.shutdowns[0]?.({ reason: 'quit' });
    expect(existsSync(rig.place.dir)).toBe(false);
  });

  it('(error) 子の実行中に親を終了 → 子の終了を待って一時データを削除する', async () => {
    const rig = aRig();
    const fake = aPort();
    wire(fake.port, {
      roles: () => rig.roles,
      root: () => rig.root,
      env: {},
      ports: rig.ports,
      pid: process.pid,
      now: () => 1,
      alive: () => true,
      pathless: () => new Set(),
    });
    const ctx = aContext(rig.repo, 'session-1');
    fake.starts[0]?.({ reason: 'startup' }, ctx);
    const tool = fake.tools[0];
    if (!isAssistantTool(tool)) {
      throw new Error('the assistant tool was not registered');
    }
    const running = tool.execute(
      'call-1',
      { tasks: [{ role: 'review', task: 'x' }] },
      undefined,
      undefined,
      { cwd: rig.repo },
    );
    await vi.waitFor(() => {
      expect(rig.children.length).toBe(1);
    });
    const child = first(rig.children);
    // 終了は待たない。停止要求が届いた時点の状態を見る
    const shutdown = Promise.resolve(fake.shutdowns[0]?.({ reason: 'quit' }));
    await vi.waitFor(() => {
      expect(child.killed).toBe(true);
    });
    expect(existsSync(rig.place.dir)).toBe(true);
    close(child, null);
    await shutdown;
    await running;
    expect(existsSync(rig.place.dir)).toBe(false);
  });

  it('(error) 委任中のセッション終了で登録一覧の取得に失敗 → 子は停止し、登録不明の作業ディレクトリと配下は残る', async () => {
    const repo = tempDir();
    const rig = aRig({
      repo,
      git: {
        topLevel: () => ({ kind: 'found', path: repo }),
        createWorktree: () => ({ kind: 'created' }),
        listWorktrees: () => ({ kind: 'failed', reason: 'git worktree list failed' }),
        removeWorktree: () => ({ kind: 'removed' }),
      },
    });
    const fake = aPort();
    wire(fake.port, {
      roles: () => rig.roles,
      root: () => rig.root,
      env: {},
      ports: rig.ports,
      pid: process.pid,
      now: () => 1,
      alive: () => true,
      pathless: () => new Set(),
    });
    const ctx = aContext(repo, 'session-1');
    fake.starts[0]?.({ reason: 'startup' }, ctx);
    ensurePlace(rig.place);
    const tree = join(rig.place.worktrees, 'review-01');
    mkdirSync(tree, { recursive: true });
    writeFileSync(join(tree, 'work.txt'), 'keep\n');
    const tool = fake.tools[0];
    if (!isAssistantTool(tool)) {
      throw new Error('the assistant tool was not registered');
    }
    const running = tool.execute(
      'call-1',
      { tasks: [{ role: 'review', task: 'x' }] },
      undefined,
      undefined,
      { cwd: repo },
    );
    await vi.waitFor(() => {
      expect(rig.children.length).toBe(1);
    });
    const child = first(rig.children);
    const shutdown = Promise.resolve(fake.shutdowns[0]?.({ reason: 'quit' }));
    await vi.waitFor(() => {
      expect(child.killed).toBe(true);
    });
    expect(existsSync(rig.place.dir)).toBe(true);
    close(child, null);
    await shutdown;
    await running;
    expect(existsSync(rig.place.dir)).toBe(true);
    expect(existsSync(join(tree, 'work.txt'))).toBe(true);
  });

  it('(happy) 使用中の別セッションの一時データは残し、使っていないものは消す', () => {
    const rig = aRig();
    const live = placeFor(rig.root, projectKey(rig.repo), 'session-live');
    const dead = placeFor(rig.root, projectKey(rig.repo), 'session-dead');
    ensurePlace(live);
    ensurePlace(dead);
    writeLock(live.dir, { pid: 111, session: 'session-live', at: 1 });
    writeLock(dead.dir, { pid: 222, session: 'session-dead', at: 1 });
    const fake = aPort();
    wire(fake.port, {
      roles: () => rig.roles,
      root: () => rig.root,
      env: {},
      ports: rig.ports,
      pid: process.pid,
      now: () => 1,
      alive: (pid) => pid === 111,
      pathless: () => new Set(),
    });
    fake.starts[0]?.({ reason: 'startup' }, aContext(rig.repo, 'session-1'));
    expect(existsSync(live.dir)).toBe(true);
    expect(existsSync(dead.dir)).toBe(false);
  });

  it('(error) 起動時の整理で登録一覧を取得できない → 対象の作業ディレクトリと配下を残す', () => {
    const repo = tempDir();
    const rig = aRig({
      repo,
      git: {
        topLevel: () => ({ kind: 'found', path: repo }),
        createWorktree: () => ({ kind: 'created' }),
        listWorktrees: () => ({ kind: 'failed', reason: 'git worktree list failed' }),
        removeWorktree: () => ({ kind: 'removed' }),
      },
    });
    const old = placeFor(rig.root, projectKey(repo), 'session-old');
    ensurePlace(old);
    const tree = join(old.worktrees, 'trial-01');
    mkdirSync(tree, { recursive: true });
    writeFileSync(join(tree, 'work.txt'), 'keep\n');
    const fake = aPort();
    wire(fake.port, {
      roles: () => rig.roles,
      root: () => rig.root,
      env: {},
      ports: rig.ports,
      pid: process.pid,
      now: () => 1,
      alive: () => true,
      pathless: () => new Set(),
    });
    fake.starts[0]?.({ reason: 'startup' }, aContext(repo, 'session-1'));
    expect(existsSync(old.dir)).toBe(true);
    expect(existsSync(join(tree, 'work.txt'))).toBe(true);
  });

  it('(happy) /reload を挟んでも会話が残り、continue が同じファイルを使う', async () => {
    const rig = aRig();
    const fake = aPort();
    wire(fake.port, {
      roles: () => rig.roles,
      root: () => rig.root,
      env: {},
      ports: rig.ports,
      pid: process.pid,
      now: () => 1,
      alive: () => true,
      pathless: () => new Set(),
    });
    const ctx = aContext(rig.repo, 'session-1');
    fake.starts[0]?.({ reason: 'startup' }, ctx);
    const conversation = conversationFile(rig.place, 'review-01');
    writeFileSync(conversation, '');
    await fake.shutdowns[0]?.({ reason: 'reload' });
    fake.starts[0]?.({ reason: 'reload' }, ctx);
    expect(existsSync(conversation)).toBe(true);

    const called = rig.run(
      'call-1',
      { tasks: [{ continue: 'review-01', task: '続きを' }] },
      undefined,
      undefined,
      { cwd: rig.repo },
    );
    await vi.waitFor(() => {
      expect(rig.children.length).toBe(1);
    });
    close(first(rig.children), 0);
    await called;
    const args = rig.calls[0] ?? [];
    expect(args[args.indexOf('--session') + 1]).toBe(conversation);
  });
});
