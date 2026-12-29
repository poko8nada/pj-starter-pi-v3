import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { gitRepo } from '../../../tooling/test-support/git-repo.fixture.ts';
import { tempDir } from '../../../tooling/test-support/temp-dir.fixture.ts';
import {
  aRig,
  aRole,
  close,
  first,
  launchAt,
  messageEnd,
  runRaw,
  send,
  textOf,
  type Rig,
} from './assistant.fixture.ts';
import { conversationFile, worktreePath } from './run/place.ts';
import type { AssistantGit } from './run/worktree.ts';

describe('会話の継続', () => {
  it('隔離ロールを新規起動して作業した後に /reload して同じ名前で続行する → ワークツリーと会話を引き継ぎ再インストールせず会話を親から分離する', async () => {
    const repo = gitRepo({ files: { 'note.txt': 'HEAD\n' }, commit: 'head' });
    writeFileSync(join(repo.dir, 'note.txt'), 'DIRTY\n');
    const trial = aRole({
      name: 'trial',
      worktree: true,
      models: ['provider/trial-first'],
      tools: ['read', 'edit'],
      limits: { turns: 5, output: 100 },
      role: '試作担当',
    });
    const rigRef: { current: Rig | undefined } = { current: undefined };
    const installShots: number[] = [];
    const rig = aRig({
      repo: repo.dir,
      git: repo.git,
      roles: [trial],
      install: (cwd, signal) => {
        void cwd;
        void signal;
        installShots.push(rigRef.current?.children.length ?? -1);
        return Promise.resolve({ kind: 'ok' });
      },
    });
    rigRef.current = rig;
    const firstRun = rig.run(
      'call-1',
      { tasks: [{ role: 'trial', task: '最初の依頼' }] },
      undefined,
      undefined,
      { cwd: repo.dir },
    );
    await vi.waitFor(() => {
      expect(rig.children.length).toBe(1);
    });
    const firstLaunch = launchAt(rig, 0);
    const conversation = conversationFile(rig.place, 'trial-01');
    expect(firstLaunch.args[firstLaunch.args.indexOf('--name') + 1]).toBe('trial-01');
    expect(firstLaunch.args[firstLaunch.args.indexOf('--session') + 1]).toBe(conversation);
    expect(firstLaunch.cwd).toBe(worktreePath(rig.place, 'trial-01'));
    expect(installShots).toEqual([0]);
    expect(readFileSync(join(worktreePath(rig.place, 'trial-01'), 'note.txt'), 'utf8')).toBe(
      'HEAD\n',
    );
    send(firstLaunch.child, messageEnd('first answer'));
    close(firstLaunch.child, 0);
    const firstResult = await firstRun;
    expect(firstResult.details.tasks).toMatchObject([
      { name: 'trial-01', state: 'done', text: 'first answer' },
    ]);
    expect(existsSync(conversation)).toBe(true);
    expect(conversation.startsWith(repo.dir)).toBe(false);

    await rig.shutdown('reload');
    rig.start('reload');
    expect(existsSync(rig.place.dir)).toBe(true);
    const continuedRun = rig.run(
      'call-2',
      { tasks: [{ continue: 'trial-01', task: '続きの依頼' }] },
      undefined,
      undefined,
      { cwd: repo.dir },
    );
    await vi.waitFor(() => {
      expect(rig.children.length).toBe(2);
    });
    const continued = launchAt(rig, 1);
    expect(continued.args[continued.args.indexOf('--name') + 1]).toBe('trial-01');
    expect(continued.args[continued.args.indexOf('--session') + 1]).toBe(conversation);
    expect(continued.cwd).toBe(worktreePath(rig.place, 'trial-01'));
    expect(installShots).toEqual([0]);
    send(continued.child, messageEnd('continued answer'));
    close(continued.child, 0);
    const continuedResult = await continuedRun;
    expect(continuedResult.details.tasks).toMatchObject([
      { name: 'trial-01', state: 'done', text: 'continued answer' },
    ]);
  });

  it('連番 99 までの会話が残る状態でリロード後に新規依頼する → 100 番の子が既存の会話とワークツリーを上書きしない', async () => {
    const repo = gitRepo({ files: { 'note.txt': 'HEAD\n' }, commit: 'head' });
    writeFileSync(join(repo.dir, 'note.txt'), 'DIRTY\n');
    const rigRef: { current: Rig | undefined } = { current: undefined };
    const installShots: number[] = [];
    const rig = aRig({
      repo: repo.dir,
      git: repo.git,
      roles: [aRole({ name: 'trial', worktree: true })],
      install: (cwd, signal) => {
        void cwd;
        void signal;
        installShots.push(rigRef.current?.children.length ?? -1);
        return Promise.resolve({ kind: 'ok' });
      },
    });
    rigRef.current = rig;
    writeFileSync(conversationFile(rig.place, 'trial-99'), 'old conversation\n');
    const oldTree = worktreePath(rig.place, 'trial-99');
    mkdirSync(oldTree, { recursive: true });
    writeFileSync(join(oldTree, 'marker.txt'), 'old marker\n');
    await rig.shutdown('reload');
    rig.start('reload');
    const hundredRun = rig.run(
      'call-1',
      { tasks: [{ role: 'trial', task: '100 番の依頼' }] },
      undefined,
      undefined,
      { cwd: repo.dir },
    );
    await vi.waitFor(() => {
      expect(rig.children.length).toBe(1);
    });
    expect(installShots).toEqual([0]);
    const hundred = launchAt(rig, 0);
    expect(hundred.args[hundred.args.indexOf('--name') + 1]).toBe('trial-100');
    expect(hundred.args[hundred.args.indexOf('--session') + 1]).toBe(
      conversationFile(rig.place, 'trial-100'),
    );
    expect(hundred.cwd).toBe(worktreePath(rig.place, 'trial-100'));
    expect(readFileSync(join(hundred.cwd, 'note.txt'), 'utf8')).toBe('HEAD\n');
    expect(readFileSync(conversationFile(rig.place, 'trial-99'), 'utf8')).toBe(
      'old conversation\n',
    );
    expect(readFileSync(join(oldTree, 'marker.txt'), 'utf8')).toBe('old marker\n');
    send(hundred.child, messageEnd('hundred answer'));
    close(hundred.child, 0);
    const hundredResult = await hundredRun;
    expect(hundredResult.details.tasks).toMatchObject([
      { name: 'trial-100', state: 'done', text: 'hundred answer' },
    ]);
  });
});

describe('継続依頼の拒否', () => {
  it('不正な継続先を正常な依頼に混ぜて送信する → 入力全体を拒否し準備も起動もせず実行中の子にも影響しない', async () => {
    const rig = aRig({
      roles: [
        aRole({ name: 'review', worktree: false }),
        aRole({ name: 'trial', worktree: false }),
      ],
    });
    writeFileSync(conversationFile(rig.place, 'review-01'), '');
    const runningTask = rig.run(
      'call-1',
      { tasks: [{ role: 'review', task: '実行中の依頼' }] },
      undefined,
      undefined,
      { cwd: rig.repo },
    );
    await vi.waitFor(() => {
      expect(rig.children.length).toBe(1);
    });
    const runningChild = first(rig.children);
    expect(rig.calls[0]?.[rig.calls[0].indexOf('--name') + 1]).toBe('review-02');
    const cases: readonly {
      readonly name: string;
      readonly params: unknown;
      readonly expected: string;
    }[] = [
      {
        name: '未知の継続先',
        params: {
          tasks: [
            { role: 'review', task: '新しい依頼' },
            { continue: 'review-09', task: 'x' },
          ],
        },
        expected: 'no such subagent in this session: review-09',
      },
      {
        name: '形が違う名前',
        params: {
          tasks: [
            { role: 'review', task: '新しい依頼' },
            { continue: 'review', task: 'x' },
          ],
        },
        expected: 'not a subagent name: review',
      },
      {
        name: '名前内の未知ロール',
        params: {
          tasks: [
            { role: 'review', task: '新しい依頼' },
            { continue: 'ghost-01', task: 'x' },
          ],
        },
        expected: 'unknown role in the name: ghost-01',
      },
      {
        name: '会話が無い子',
        params: {
          tasks: [
            { role: 'review', task: '新しい依頼' },
            { continue: 'trial-02', task: 'x' },
          ],
        },
        expected: 'no such subagent in this session: trial-02',
      },
      {
        name: '実行中の子',
        params: {
          tasks: [
            { role: 'review', task: '新しい依頼' },
            { continue: 'review-02', task: 'x' },
          ],
        },
        expected: 'the subagent is still running: review-02',
      },
      {
        name: '同じ継続先の重複',
        params: {
          tasks: [
            { role: 'review', task: '新しい依頼' },
            { continue: 'review-01', task: 'a' },
            { continue: 'review-01', task: 'b' },
          ],
        },
        expected: 'the same subagent is continued twice: review-01',
      },
    ];
    const results = await Promise.all(
      cases.map(async (entry, index) => ({
        entry,
        result: await runRaw(rig, entry.params, `invalid-${index}`),
      })),
    );
    for (const { entry, result } of results) {
      expect(result, entry.name).toMatchObject({ isError: true });
      expect(textOf(result), entry.name).toContain(entry.expected);
    }
    expect(rig.children).toHaveLength(1);
    expect(rig.calls).toHaveLength(1);
    expect(runningChild.killed).toBe(false);
    send(runningChild, messageEnd('running answer'));
    close(runningChild, 0);
    const result = await runningTask;
    expect(result.details.tasks).toMatchObject([
      { name: 'review-02', state: 'done', text: 'running answer' },
    ]);
  });

  it('worktree が消えている子を続行する → 新しいワークツリーも親の作業ディレクトリも使わず起動できないと返す', async () => {
    const repo = tempDir();
    let createCalls = 0;
    let installCalls = 0;
    const git: AssistantGit = {
      topLevel: () => ({ kind: 'found', path: repo }),
      createWorktree: () => {
        createCalls += 1;
        return { kind: 'created' };
      },
      listWorktrees: () => ({ kind: 'listed', paths: [] }),
      removeWorktree: () => ({ kind: 'removed' }),
    };
    const rig = aRig({
      repo,
      git,
      roles: [aRole({ name: 'trial', worktree: true })],
      install: () => {
        installCalls += 1;
        return Promise.resolve({ kind: 'ok' });
      },
    });
    writeFileSync(conversationFile(rig.place, 'trial-01'), '');
    const result = await rig.run(
      'call-1',
      { tasks: [{ continue: 'trial-01', task: '続き' }] },
      undefined,
      undefined,
      { cwd: repo },
    );
    expect(result.details.tasks).toMatchObject([{ name: 'trial-01', state: 'failed' }]);
    expect(result.details.tasks[0]?.text).toContain('trial-01');
    expect(result.details.tasks[0]?.text).toContain('gone');
    expect(createCalls).toBe(0);
    expect(installCalls).toBe(0);
    expect(rig.children).toEqual([]);
  });
});

describe('worktree のない継続', () => {
  it('worktree を使わないロールを新規依頼して同じ名前で続行する → 親の作業ディレクトリと会話を引き継ぎワークツリーとインストールを使わない', async () => {
    const repo = tempDir();
    let createCalls = 0;
    let installCalls = 0;
    const git: AssistantGit = {
      topLevel: () => ({ kind: 'found', path: repo }),
      createWorktree: () => {
        createCalls += 1;
        return { kind: 'created' };
      },
      listWorktrees: () => ({ kind: 'listed', paths: [] }),
      removeWorktree: () => ({ kind: 'removed' }),
    };
    const rig = aRig({
      repo,
      git,
      roles: [aRole({ name: 'review', worktree: false })],
      install: () => {
        installCalls += 1;
        return Promise.resolve({ kind: 'ok' });
      },
    });
    const firstRun = rig.run(
      'call-1',
      { tasks: [{ role: 'review', task: '最初の依頼' }] },
      undefined,
      undefined,
      { cwd: repo },
    );
    await vi.waitFor(() => {
      expect(rig.children.length).toBe(1);
    });
    const firstLaunch = launchAt(rig, 0);
    const conversation = conversationFile(rig.place, 'review-01');
    expect(firstLaunch.cwd).toBe(repo);
    expect(firstLaunch.args[firstLaunch.args.indexOf('--name') + 1]).toBe('review-01');
    expect(firstLaunch.args[firstLaunch.args.indexOf('--session') + 1]).toBe(conversation);
    send(firstLaunch.child, messageEnd('first answer'));
    close(firstLaunch.child, 0);
    const firstResult = await firstRun;
    expect(firstResult.details.tasks).toMatchObject([
      { name: 'review-01', state: 'done', text: 'first answer' },
    ]);

    const secondRun = rig.run(
      'call-2',
      { tasks: [{ continue: 'review-01', task: '続きの依頼' }] },
      undefined,
      undefined,
      { cwd: repo },
    );
    await vi.waitFor(() => {
      expect(rig.children.length).toBe(2);
    });
    const secondLaunch = launchAt(rig, 1);
    expect(secondLaunch.cwd).toBe(repo);
    expect(secondLaunch.args[secondLaunch.args.indexOf('--name') + 1]).toBe('review-01');
    expect(secondLaunch.args[secondLaunch.args.indexOf('--session') + 1]).toBe(conversation);
    send(secondLaunch.child, messageEnd('second answer'));
    close(secondLaunch.child, 0);
    const secondResult = await secondRun;
    expect(secondResult.details.tasks).toMatchObject([
      { name: 'review-01', state: 'done', text: 'second answer' },
    ]);
    expect(createCalls).toBe(0);
    expect(installCalls).toBe(0);
  });
});
