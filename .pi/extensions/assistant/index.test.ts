import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { gitRepo } from '../../../tooling/test-support/git-repo.fixture.ts';
import { tempDir } from '../../../tooling/test-support/temp-dir.fixture.ts';
import type { FakeChild } from './child-process.fixture.ts';
import {
  AVAILABLE,
  aRig,
  aRole,
  close,
  extensionsOf,
  first,
  messageEnd,
  runRaw,
  send,
  textOf,
  type Rig,
} from './assistant.fixture.ts';
import { parseLimits } from './policy/access.ts';
import { configDirOf, loadRoles, type Role } from './policy/types.ts';
import { readLock, writeLock, type LockRecord } from './run/lock.ts';
import { conversationFile, ensurePlace, placeFor, projectKey, worktreePath } from './run/place.ts';
import type { InstallRunner } from './run/preparation.ts';
import type { AssistantGit } from './run/worktree.ts';

/** 拡張側の設定ディレクトリにロール設定を書く */
function writeConfig(configDir: string, roles: readonly Role[]): void {
  mkdirSync(configDir, { recursive: true });
  writeFileSync(join(configDir, 'assistant.json'), JSON.stringify({ types: roles }));
}

/** 起動した子を名前から取り出す */
interface Started {
  readonly child: FakeChild;
  readonly args: readonly string[];
  readonly env: NodeJS.ProcessEnv;
  readonly cwd: string;
}

function started(rig: Rig, name: string): Started {
  const index = rig.calls.findIndex((args) => args[args.indexOf('--name') + 1] === name);
  const args = rig.calls[index];
  const child = rig.children[index];
  const spawnOptions = rig.spawns[index];
  if (args === undefined || child === undefined || spawnOptions === undefined) {
    throw new Error(`child ${name} was not started`);
  }
  return { child, args, env: spawnOptions.env, cwd: spawnOptions.cwd };
}

/** 子に渡った起動条件がロールの設定と一致することを確かめる */
interface LaunchPlan {
  readonly task: string;
  readonly cwd: string;
  readonly pathless: readonly string[];
}

function expectLaunch(rig: Rig, name: string, role: Role, plan: LaunchPlan): void {
  const run = started(rig, name);
  const args = run.args;
  expect(args).toContain('--no-approve');
  expect(args).toContain('--no-skills');
  expect(args).toContain('--no-mcp');
  expect(args).not.toContain('--no-extensions');
  expect(args[args.indexOf('--model') + 1]).toBe(role.models[0]);
  expect(args[args.indexOf('--tools') + 1]).toBe(role.tools.join(','));
  expect(args[args.indexOf('--append-system-prompt') + 1]).toBe(role.role);
  expect(args[args.indexOf('--session') + 1]).toBe(conversationFile(rig.place, name));
  expect(extensionsOf(args).some((path) => path.endsWith('policy/guard.ts'))).toBe(true);
  expect(extensionsOf(args).some((path) => path.endsWith('quality-gate/index.ts'))).toBe(
    role.worktree,
  );
  expect(parseLimits(run.env.ASSISTANT_POLICY)).toEqual({
    state: 'set',
    paths: role.paths,
    bash: role.bash,
    pathless: plan.pathless,
  });
  expect(run.env.ASSISTANT_TURNS).toBe(String(role.limits.turns));
  expect(run.cwd).toBe(plan.cwd);
  expect(args.join('\n')).not.toContain(plan.task);
  expect(run.child.stdinText).toEqual([plan.task]);
}

/** 過去の場所を作り、ロックと作業ディレクトリを置く */
function seedPlace(
  root: string,
  project: string,
  session: string,
  lock?: LockRecord | 'broken',
): ReturnType<typeof placeFor> {
  const place = placeFor(root, project, session);
  ensurePlace(place);
  if (lock === 'broken') {
    writeFileSync(join(place.dir, 'lock.json'), '{');
  } else if (lock !== undefined) {
    writeLock(place.dir, lock);
  }
  const tree = join(place.worktrees, 'review-01');
  mkdirSync(tree, { recursive: true });
  writeFileSync(join(tree, 'work.txt'), 'keep\n');
  return place;
}

/** 登録の一覧取得に失敗する Git */
function failingListGit(repo: string): AssistantGit {
  return {
    topLevel: () => ({ kind: 'found', path: repo }),
    createWorktree: () => ({ kind: 'created' }),
    listWorktrees: () => ({ kind: 'failed', reason: 'git worktree list failed' }),
    removeWorktree: () => ({ kind: 'removed' }),
  };
}

describe('代理実行の委任', () => {
  it('作業側と拡張側でロール設定が異なる隔離環境で複数ロールに委任し設定を編集して再委任する → 拡張側の設定を呼び出しごとに読み直し複数の子を並列に扱う', async () => {
    const repo = gitRepo({ files: { 'note.txt': 'HEAD\n' }, commit: 'head' });
    writeFileSync(join(repo.dir, 'note.txt'), 'DIRTY\n');
    mkdirSync(join(repo.dir, '.pi', 'config'), { recursive: true });
    writeFileSync(join(repo.dir, '.pi', 'config', 'assistant.json'), '{');
    const extensionRoot = tempDir();
    const configDir = configDirOf(join(extensionRoot, '.pi', 'extensions', 'assistant'));
    const review = aRole({
      name: 'review',
      models: ['provider/review-first', 'provider/review-second'],
      tools: ['read', 'grep'],
      worktree: false,
      paths: [],
      bash: ['git diff'],
      limits: { turns: 3, output: 100 },
      role: 'レビュー担当',
    });
    const trial = aRole({
      name: 'trial',
      models: ['provider/trial-first'],
      tools: ['read', 'edit', 'bash'],
      worktree: true,
      paths: ['allowed/**'],
      bash: ['git status'],
      limits: { turns: 4, output: 200 },
      role: '試作担当',
    });
    writeConfig(configDir, [review, trial]);
    const rig = aRig({
      repo: repo.dir,
      git: repo.git,
      rolesOf: () => loadRoles(configDir, AVAILABLE),
      pathless: () => new Set(['bash', 'web_search']),
    });
    writeFileSync(conversationFile(rig.place, 'trial-03'), '');

    const running = rig.run(
      'call-1',
      {
        tasks: [
          { role: 'review', task: '最初のレビュー' },
          { role: 'review', task: '2 番目のレビュー' },
          { role: 'trial', task: '試作の依頼' },
        ],
      },
      undefined,
      undefined,
      { cwd: repo.dir },
    );
    await vi.waitFor(() => {
      expect(rig.children.length).toBe(3);
    });
    expectLaunch(rig, 'review-04', review, {
      task: '最初のレビュー',
      cwd: repo.dir,
      pathless: [],
    });
    expectLaunch(rig, 'review-05', review, {
      task: '2 番目のレビュー',
      cwd: repo.dir,
      pathless: [],
    });
    expectLaunch(rig, 'trial-06', trial, {
      task: '試作の依頼',
      cwd: worktreePath(rig.place, 'trial-06'),
      pathless: ['bash'],
    });
    expect(readFileSync(join(worktreePath(rig.place, 'trial-06'), 'note.txt'), 'utf8')).toBe(
      'HEAD\n',
    );

    let settled = false;
    void running.then(() => {
      settled = true;
    });
    send(started(rig, 'trial-06').child, messageEnd('試作で報告した失敗', 'error'));
    close(started(rig, 'trial-06').child, 0);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(settled).toBe(false);
    send(started(rig, 'review-05').child, {
      type: 'tool_execution_start',
      toolName: 'read',
      args: { path: 'a' },
    });
    send(started(rig, 'review-05').child, messageEnd('終了コードだけ異常'));
    close(started(rig, 'review-05').child, 1);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(settled).toBe(false);
    send(started(rig, 'review-04').child, messageEnd('review ok'));
    close(started(rig, 'review-04').child, 0);
    const result = await running;

    expect(result.details.tasks.map((row) => [row.name, row.state])).toEqual([
      ['review-04', 'done'],
      ['review-05', 'failed'],
      ['trial-06', 'failed'],
    ]);
    expect(textOf(result)).toContain('review ok');
    expect(textOf(result)).toContain('Assistant  1/3 done');

    const updated = aRole({
      name: 'review',
      models: ['provider/review-updated'],
      tools: ['read'],
      worktree: false,
      paths: ['issue/**/*.md'],
      bash: ['git log'],
      limits: { turns: 7, output: 150 },
      role: '更新したレビュー担当',
    });
    writeConfig(configDir, [updated]);
    const next = rig.run(
      'call-2',
      { tasks: [{ role: 'review', task: '更新後の依頼' }] },
      undefined,
      undefined,
      { cwd: repo.dir },
    );
    await vi.waitFor(() => {
      expect(rig.children.length).toBe(4);
    });
    expectLaunch(rig, 'review-07', updated, {
      task: '更新後の依頼',
      cwd: repo.dir,
      pathless: [],
    });
    send(started(rig, 'review-07').child, messageEnd('updated answer'));
    close(started(rig, 'review-07').child, 0);
    const updatedResult = await next;
    expect(updatedResult.details.tasks.map((row) => [row.name, row.state])).toEqual([
      ['review-07', 'done'],
    ]);
    expect(textOf(updatedResult)).toContain('updated answer');
  });
});

describe('委任の拒否と準備の失敗', () => {
  it.each([
    {
      name: '空の tasks',
      params: { tasks: [] },
      expected: 'tasks must be a non-empty array',
    },
    {
      name: '正常な依頼への未知ロールの混入',
      params: {
        tasks: [
          { role: 'review', task: 'ok' },
          { role: 'ghost', task: 'x' },
        ],
      },
      expected: 'unknown role: ghost',
    },
    {
      name: 'role と continue の両指定',
      params: { tasks: [{ role: 'review', continue: 'review-01', task: 'x' }] },
      expected: 'tasks must be a non-empty array',
    },
    {
      name: 'role と continue の両欠落',
      params: { tasks: [{ task: 'x' }] },
      expected: 'tasks must be a non-empty array',
    },
    {
      name: 'task の欠落',
      params: { tasks: [{ role: 'review' }] },
      expected: 'tasks must be a non-empty array',
    },
    {
      name: '余分なプロパティ',
      params: { tasks: [{ role: 'review', task: 'x', extra: 1 }] },
      expected: 'tasks must be a non-empty array',
    },
    {
      name: '未知ロールだけの依頼',
      params: { tasks: [{ role: 'ghost', task: 'x' }] },
      expected: 'unknown role: ghost',
    },
    {
      name: 'オブジェクトでない引数',
      params: 'tasks',
      expected: 'tasks must be a non-empty array',
    },
  ])(
    '$name を送信する → 理由付きで入力全体を拒否し準備も起動もしない',
    async ({ params, expected }) => {
      let installCalls = 0;
      const rig = aRig({
        roles: [aRole({ name: 'review', worktree: false })],
        install: () => {
          installCalls += 1;
          return Promise.resolve({ kind: 'ok' });
        },
      });
      const result = await runRaw(rig, params);
      expect(result).toMatchObject({ isError: true });
      expect(textOf(result)).toContain(expected);
      expect(rig.children).toEqual([]);
      expect(rig.calls).toEqual([]);
      expect(installCalls).toBe(0);
    },
  );

  it.each([
    { name: '設定ファイルが読めない', config: undefined, code: 'unreadable-config' },
    { name: 'JSON が壊れている', config: '{', code: 'invalid-json' },
    { name: 'ロールが空', config: JSON.stringify({ types: [] }), code: 'bad-shape' },
    {
      name: 'tools が空',
      config: JSON.stringify({ types: [aRole({ name: 'review', tools: [] })] }),
      code: 'bad-shape',
    },
    {
      name: 'turns が 0',
      config: JSON.stringify({
        types: [aRole({ name: 'review', limits: { turns: 0, output: 1 } })],
      }),
      code: 'bad-shape',
    },
    {
      name: 'output が 0',
      config: JSON.stringify({
        types: [aRole({ name: 'review', limits: { turns: 1, output: 0 } })],
      }),
      code: 'bad-shape',
    },
    {
      name: '上限が非整数',
      config: JSON.stringify({
        types: [aRole({ name: 'review', limits: { turns: 1.5, output: 1 } })],
      }),
      code: 'bad-shape',
    },
    {
      name: '型違反',
      config: JSON.stringify({
        types: [{ ...aRole({ name: 'review' }), worktree: 'yes' }],
      }),
      code: 'bad-shape',
    },
    {
      name: 'ロール名が重複',
      config: JSON.stringify({
        types: [aRole({ name: 'review' }), aRole({ name: 'review' })],
      }),
      code: 'duplicate-name',
    },
    {
      name: '公開されていないツール',
      config: JSON.stringify({
        types: [aRole({ name: 'review', tools: ['read', 'ghost_tool'] })],
      }),
      code: 'unknown-tool',
    },
  ])('$name 状態で委任する → 設定を拒否して子を起動しない', async ({ config, code }) => {
    const configDir = configDirOf(join(tempDir(), '.pi', 'extensions', 'assistant'));
    if (config !== undefined) {
      mkdirSync(configDir, { recursive: true });
      writeFileSync(join(configDir, 'assistant.json'), config);
    }
    let installCalls = 0;
    const rig = aRig({
      rolesOf: () => loadRoles(configDir, AVAILABLE),
      install: () => {
        installCalls += 1;
        return Promise.resolve({ kind: 'ok' });
      },
    });
    await expect(
      rig.run('call-1', { tasks: [{ role: 'review', task: 'x' }] }, undefined, undefined, {
        cwd: rig.repo,
      }),
    ).rejects.toMatchObject({ code });
    expect(rig.children).toEqual([]);
    expect(rig.calls).toEqual([]);
    expect(installCalls).toBe(0);
  });

  it.each([
    {
      name: 'ワークツリーの作成に失敗',
      cause: 'worktree' as const,
      expected: 'could not create the worktree',
    },
    {
      name: 'インストールに失敗',
      cause: 'install' as const,
      expected: 'ERR_PNPM',
    },
  ])('$name する → その子を起動せず理由を返し他の依頼は完了できる', async ({ cause, expected }) => {
    const repo = tempDir();
    let installCalls = 0;
    const git: AssistantGit = {
      topLevel: () => ({ kind: 'found', path: repo }),
      createWorktree: () =>
        cause === 'worktree' ? { kind: 'failed', reason: 'fatal: exists' } : { kind: 'created' },
      listWorktrees: () => ({ kind: 'listed', paths: [] }),
      removeWorktree: () => ({ kind: 'removed' }),
    };
    const install: InstallRunner = () => {
      installCalls += 1;
      return Promise.resolve(
        cause === 'install' ? { kind: 'failed', reason: 'ERR_PNPM' } : { kind: 'ok' },
      );
    };
    const rig = aRig({
      repo,
      git,
      install,
      roles: [aRole({ name: 'trial', worktree: true }), aRole({ name: 'review', worktree: false })],
    });
    const running = rig.run(
      'call-1',
      {
        tasks: [
          { role: 'trial', task: 'a' },
          { role: 'review', task: 'b' },
        ],
      },
      undefined,
      undefined,
      { cwd: repo },
    );
    await vi.waitFor(() => {
      expect(rig.children.length).toBe(1);
    });
    send(started(rig, 'review-02').child, messageEnd('review answer'));
    close(started(rig, 'review-02').child, 0);
    const result = await running;
    expect(result.details.tasks.map((row) => [row.name, row.state])).toEqual([
      ['trial-01', 'failed'],
      ['review-02', 'done'],
    ]);
    expect(result.details.tasks[0]?.text).toContain(expected);
    expect(textOf(result)).toContain('review answer');
    expect(rig.children).toHaveLength(1);
    expect(rig.calls).toHaveLength(1);
    expect(installCalls).toBe(cause === 'install' ? 1 : 0);
  });
});

describe('子の失敗とセッションの片付け', () => {
  it.each([
    {
      name: 'エラー報告のあと正常終了',
      finish: (child: FakeChild) => {
        send(child, messageEnd('tool failure', 'error'));
        close(child, 0);
      },
    },
    {
      name: '終了コードだけが異常',
      finish: (child: FakeChild) => {
        send(child, messageEnd('tool failure'));
        close(child, 1);
      },
    },
  ])('ツール使用後に$name する → 別モデルで繰り返さず失敗を返す', async ({ finish }) => {
    const rig = aRig({
      roles: [
        aRole({ name: 'review', worktree: false, models: ['provider/first', 'provider/second'] }),
      ],
    });
    const running = rig.run(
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
    send(child, { type: 'tool_execution_start', toolName: 'read', args: { path: 'a' } });
    finish(child);
    const result = await running;
    expect(result.details.tasks).toMatchObject([{ name: 'review-01', state: 'failed' }]);
    expect(result.details.tasks[0]?.text).toContain('tool failure');
    expect(rig.children).toHaveLength(1);
    expect(rig.calls.map((args) => args[args.indexOf('--model') + 1])).toEqual(['provider/first']);
  });

  it('同じリポジトリの過去の一時データが残っている状態でセッションを開始する → 終了済みとロック無しを片付け、稼働中・破損・別リポジトリは残す', () => {
    const repo = join(tempDir(), 'project');
    const otherRepo = join(tempDir(), 'nested', 'project');
    const removed: string[] = [];
    const git: AssistantGit = {
      topLevel: () => ({ kind: 'found', path: repo }),
      createWorktree: () => ({ kind: 'created' }),
      listWorktrees: (_repo, worktreesDir) => ({
        kind: 'listed',
        paths: existsSync(join(worktreesDir, 'review-01')) ? [join(worktreesDir, 'review-01')] : [],
      }),
      removeWorktree: (_repo, path) => {
        removed.push(path);
        return { kind: 'removed' };
      },
    };
    const rig = aRig({
      autoStart: false,
      repo,
      git,
      alive: (pid) => pid === 222 || pid === 314,
      pid: 314,
      now: () => 123,
      session: 'session-current',
    });
    const project = projectKey(repo);
    const dead = seedPlace(rig.root, project, 'session-dead', {
      pid: 111,
      session: 'session-dead',
      at: 1,
    });
    const noLock = seedPlace(rig.root, project, 'session-nolock');
    const live = seedPlace(rig.root, project, 'session-live', {
      pid: 222,
      session: 'session-live',
      at: 1,
    });
    const broken = seedPlace(rig.root, project, 'session-broken', 'broken');
    const other = seedPlace(rig.root, projectKey(otherRepo), 'session-other', {
      pid: 111,
      session: 'session-other',
      at: 1,
    });
    rig.start('startup');
    expect(existsSync(dead.dir)).toBe(false);
    expect(existsSync(noLock.dir)).toBe(false);
    expect(removed.toSorted()).toEqual(
      [join(dead.worktrees, 'review-01'), join(noLock.worktrees, 'review-01')].toSorted(),
    );
    expect(existsSync(live.dir)).toBe(true);
    expect(existsSync(broken.dir)).toBe(true);
    expect(existsSync(other.dir)).toBe(true);
    expect(existsSync(join(live.worktrees, 'review-01', 'work.txt'))).toBe(true);
    expect(rig.place.dir).toBe(join(rig.root, project, 'session-current'));
    expect(existsSync(join(rig.place.dir, 'worktrees'))).toBe(true);
    expect(existsSync(join(rig.place.dir, 'conversations'))).toBe(true);
    expect(readLock(rig.place.dir)).toEqual({ pid: 314, session: 'session-current', at: 123 });
  });
});

describe('上限停止とモデル切り替え', () => {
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
  ])('最初のモデルが作業前に $name で失敗 → 次のモデルの回答が親に届く', async ({ fail }) => {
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

  it('作業前に全てのモデルが非ゼロ終了 → 候補を使い切り最後の失敗を返す', async () => {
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
    '$name の上限に達した後に後着本文が届く → 正常終了でも失敗とし、上限の種類と停止時点の本文だけを返して別モデルで再実行しない',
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

  it('上限に達した時点で本文がない → 停止理由だけを返す', async () => {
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

describe('親セッションの一時データ', () => {
  it('委任中のセッション終了で登録一覧の取得に失敗 → 子は停止し、登録不明の作業ディレクトリと配下は残る', async () => {
    const repo = tempDir();
    const rig = aRig({
      repo,
      git: failingListGit(repo),
      roles: [aRole({ name: 'review', worktree: false })],
    });
    mkdirSync(join(rig.place.worktrees, 'review-01'), { recursive: true });
    writeFileSync(join(rig.place.worktrees, 'review-01', 'work.txt'), 'keep\n');
    const running = rig.run(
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
    const shutdown = rig.shutdown('quit');
    await vi.waitFor(() => {
      expect(child.killed).toBe(true);
    });
    expect(existsSync(rig.place.dir)).toBe(true);
    close(child, null);
    await shutdown;
    await running;
    expect(existsSync(rig.place.dir)).toBe(true);
    expect(existsSync(join(rig.place.worktrees, 'review-01', 'work.txt'))).toBe(true);
  });

  it('起動時の整理で登録一覧の取得に失敗 → 対象の作業ディレクトリと配下を残す', () => {
    const repo = tempDir();
    const rig = aRig({
      autoStart: false,
      repo,
      git: failingListGit(repo),
      session: 'session-1',
    });
    const old = seedPlace(rig.root, projectKey(repo), 'session-old');
    rig.start('startup');
    expect(existsSync(old.dir)).toBe(true);
    expect(existsSync(join(old.worktrees, 'review-01', 'work.txt'))).toBe(true);
  });
});
