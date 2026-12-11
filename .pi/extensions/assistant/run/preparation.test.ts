import { mkdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createFakeGit } from '../../../../test/fake-git.fixture.ts';
import { tempDir } from '../../../../test/temp-dir.ts';
import { aRole } from '../assistant.fixture.ts';
import { placeFor, worktreePath } from './place.ts';
import {
  prepare,
  type InstallResult,
  type InstallRunner,
  type PreparationInput,
} from './preparation.ts';

/** 準備に渡す材料。変えたい所だけ渡す */
function anInput(overrides: Partial<PreparationInput> = {}): PreparationInput {
  return {
    place: placeFor(tempDir(), 'repo-1234abcd', 'session-1'),
    name: 'trial-01',
    role: aRole(),
    cwd: '/parent',
    repo: '/repo',
    continued: false,
    signal: undefined,
    ...overrides,
  };
}

/** 呼ばれた命令を覚える偽の git */
function aGit(calls: string[][] = []): ReturnType<typeof createFakeGit> {
  return createFakeGit((_cwd, args) => {
    calls.push([...args]);
    return { status: 0, stdout: '', stderr: '' };
  });
}

/** 決まった結果を返す偽のインストール。呼ばれた回数を数える */
function anInstall(result: InstallResult, count?: { value: number }): InstallRunner {
  return (cwd) => {
    void cwd;
    if (count !== undefined) {
      count.value += 1;
    }
    return Promise.resolve(result);
  };
}

describe('準備', () => {
  it('(happy) 専用ワークツリーを使わないロール → 親の作業ディレクトリで起動できる', async () => {
    const calls: string[][] = [];
    const count = { value: 0 };
    const result = await prepare(anInput({ role: aRole({ worktree: false }) }), {
      git: aGit(calls).git,
      install: anInstall({ kind: 'ok' }, count),
    });
    expect(result).toEqual({ kind: 'ready', cwd: '/parent' });
    expect(count.value).toBe(0);
    expect(calls).toEqual([]);
  });

  it('(happy) 専用ワークツリーの新規 → HEAD から作り、依存を入れてから起動できる', async () => {
    const calls: string[][] = [];
    const input = anInput();
    let installCwd = '';
    const result = await prepare(input, {
      git: aGit(calls).git,
      install: (cwd) => {
        installCwd = cwd;
        return Promise.resolve({ kind: 'ok' });
      },
    });
    const path = worktreePath(input.place, input.name);
    expect(calls).toEqual([['worktree', 'add', '--detach', path, 'HEAD']]);
    expect(installCwd).toBe(path);
    expect(result).toEqual({ kind: 'ready', cwd: path, worktree: path });
  });

  it('(error) 依存の導入が失敗 → 起動不可', async () => {
    const result = await prepare(anInput(), {
      git: aGit().git,
      install: anInstall({ kind: 'failed', reason: 'ERR_PNPM' }),
    });
    expect(result).toEqual({ kind: 'failed', cause: 'install', reason: 'ERR_PNPM' });
  });

  it('(error) 依存の導入が中断された → 起動不可', async () => {
    const result = await prepare(anInput(), {
      git: aGit().git,
      install: anInstall({ kind: 'aborted' }),
    });
    expect(result).toEqual({ kind: 'aborted' });
  });

  it('(happy) 継続先のワークツリーがある → 同じワークツリーを起動先にする', async () => {
    const input = anInput({ continued: true });
    const path = worktreePath(input.place, input.name);
    mkdirSync(path, { recursive: true });
    const calls: string[][] = [];
    const result = await prepare(input, {
      git: aGit(calls).git,
      install: anInstall({ kind: 'ok' }),
    });
    expect(result).toEqual({ kind: 'ready', cwd: path, worktree: path });
    expect(calls).toEqual([]);
  });

  it('(happy) 継続先のワークツリーがある → 依存を入れ直さずに準備を終える', async () => {
    const input = anInput({ continued: true });
    mkdirSync(worktreePath(input.place, input.name), { recursive: true });
    const result = await prepare(input, {
      git: aGit().git,
      // 呼ばれたら失敗する。呼ばれなければ準備は成功する
      install: anInstall({ kind: 'failed', reason: 'the install must not run' }),
    });
    expect(result).toMatchObject({ kind: 'ready' });
  });

  it('(error) 継続先のワークツリーがない → 起動不可', async () => {
    const result = await prepare(anInput({ continued: true }), {
      git: aGit().git,
      install: anInstall({ kind: 'ok' }),
    });
    expect(result).toMatchObject({ kind: 'failed', cause: 'gone' });
  });

  it('(error) 中断済み → ワークツリーも作らない', async () => {
    const controller = new AbortController();
    controller.abort();
    const calls: string[][] = [];
    const result = await prepare(anInput({ signal: controller.signal }), {
      git: aGit(calls).git,
      install: anInstall({ kind: 'ok' }),
    });
    expect(result).toEqual({ kind: 'aborted' });
    expect(calls).toEqual([]);
  });

  it('(error) ワークツリーを作れない → 起動不可', async () => {
    const git = createFakeGit(() => ({ status: 128, stdout: '', stderr: 'fatal: exists' }));
    const result = await prepare(anInput(), {
      git: git.git,
      install: anInstall({ kind: 'ok' }),
    });
    expect(result).toMatchObject({ kind: 'failed', cause: 'worktree' });
  });
});
