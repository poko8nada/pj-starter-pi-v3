import { mkdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { tempDir } from '../../../../tooling/test-support/temp-dir.fixture.ts';
import { aRole } from '../assistant.fixture.ts';
import { placeFor, worktreePath } from './place.ts';
import {
  prepare,
  type InstallResult,
  type InstallRunner,
  type PreparationInput,
} from './preparation.ts';
import type { AssistantGit } from './worktree.ts';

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

/** 呼ばれた場所を記録する偽の Git である */
function aGit(overrides: Partial<AssistantGit> = {}): AssistantGit {
  return {
    topLevel: () => ({ kind: 'found', path: '/repo' }),
    createWorktree: () => ({ kind: 'created' }),
    listWorktrees: () => ({ kind: 'listed', paths: [] }),
    removeWorktree: () => ({ kind: 'removed' }),
    ...overrides,
  };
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
    const created: string[] = [];
    const count = { value: 0 };
    const result = await prepare(anInput({ role: aRole({ worktree: false }) }), {
      git: aGit({
        createWorktree: (_repo, path) => {
          created.push(path);
          return { kind: 'created' };
        },
      }),
      install: anInstall({ kind: 'ok' }, count),
    });
    expect(result).toEqual({ kind: 'ready', cwd: '/parent' });
    expect(count.value).toBe(0);
    expect(created).toEqual([]);
  });

  it('(happy) 専用ワークツリーの新規 → 作った場所に依存を入れてから起動できる', async () => {
    const created: (readonly [string, string])[] = [];
    const input = anInput();
    let installCwd = '';
    const result = await prepare(input, {
      git: aGit({
        createWorktree: (repo, path) => {
          created.push([repo, path]);
          return { kind: 'created' };
        },
      }),
      install: (cwd) => {
        installCwd = cwd;
        return Promise.resolve({ kind: 'ok' });
      },
    });
    const path = worktreePath(input.place, input.name);
    expect(created).toEqual([['/repo', path]]);
    expect(installCwd).toBe(path);
    expect(result).toEqual({ kind: 'ready', cwd: path, worktree: path });
  });

  it('(error) 依存の導入が失敗 → 起動不可', async () => {
    const result = await prepare(anInput(), {
      git: aGit(),
      install: anInstall({ kind: 'failed', reason: 'ERR_PNPM' }),
    });
    expect(result).toEqual({ kind: 'failed', cause: 'install', reason: 'ERR_PNPM' });
  });

  it('(error) 依存の導入が中断された → 起動不可', async () => {
    const result = await prepare(anInput(), {
      git: aGit(),
      install: anInstall({ kind: 'aborted' }),
    });
    expect(result).toEqual({ kind: 'aborted' });
  });

  it('(happy) 継続先のワークツリーが残っている → そのまま起動先として再利用する', async () => {
    const input = anInput({ continued: true });
    const path = worktreePath(input.place, input.name);
    mkdirSync(path, { recursive: true });
    let created = false;
    const result = await prepare(input, {
      git: aGit({
        createWorktree: () => {
          created = true;
          return { kind: 'created' };
        },
      }),
      install: anInstall({ kind: 'failed', reason: 'the install must not run' }),
    });
    expect(result).toEqual({ kind: 'ready', cwd: path, worktree: path });
    expect(created).toBe(false);
  });

  it('(error) 継続先のワークツリーがない → 起動不可', async () => {
    const result = await prepare(anInput({ continued: true }), {
      git: aGit(),
      install: anInstall({ kind: 'ok' }),
    });
    expect(result).toMatchObject({ kind: 'failed', cause: 'gone' });
  });

  it('(error) 中断済み → ワークツリーも作らない', async () => {
    const controller = new AbortController();
    controller.abort();
    let created = false;
    const result = await prepare(anInput({ signal: controller.signal }), {
      git: aGit({
        createWorktree: () => {
          created = true;
          return { kind: 'created' };
        },
      }),
      install: anInstall({ kind: 'ok' }),
    });
    expect(result).toEqual({ kind: 'aborted' });
    expect(created).toBe(false);
  });

  it('(error) ワークツリーを作れない → 起動不可', async () => {
    const result = await prepare(anInput(), {
      git: aGit({ createWorktree: () => ({ kind: 'failed', reason: 'fatal: exists' }) }),
      install: anInstall({ kind: 'ok' }),
    });
    expect(result).toMatchObject({ kind: 'failed', cause: 'worktree' });
  });
});
