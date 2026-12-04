import { describe, expect, it } from 'vitest';
import { tempDir } from '../../../../test/temp-dir.ts';
import { aRunRecord, aToolCall, START_TOKEN } from '../consult.fixture.ts';
import { createWorktreeGit, type WorktreeGit } from '../worktree.fixture.ts';
import { branchFor, findWorktree, topLevel, type WorktreeDeps } from '../run/worktree.ts';
import { placeFor } from '../run/place.ts';
import type { CheckRecord, RunRecord } from '../run/log.ts';
import { busyIn, createWorktreeTool, removeText } from './worktree.ts';

// 道具の面（new / list / remove の形）と、記録から busy を決める純粋な判断を試す。
// 記録を読む busy の I/O は `index.worktree.test.ts` が入口で見る。

function depsFor(fake: WorktreeGit): WorktreeDeps {
  return { git: fake.git, root: tempDir() };
}

type Outcome = Awaited<ReturnType<ReturnType<typeof createWorktreeTool>>>;

/** 固定の時刻。記録の読み書きと worktree の作成はこの日で行う */
const NOW = new Date('2024-05-06T07:08:09Z');

/** 道具は位置で 5 つ受け取る。保存場所は cwd から決め、ここで組み立てる */
function call(
  params: Record<string, unknown>,
  cwd: string,
  deps: WorktreeDeps,
  check?: CheckRecord,
): Promise<Outcome> {
  const place = placeFor(deps.root, topLevel(cwd, deps));
  return createWorktreeTool({ place, deps, now: () => NOW, check })(
    ...aToolCall(params, { cwd }, 'call-1'),
  );
}

function aNewWorktree(dir: string, deps: WorktreeDeps, id = '2-b') {
  return call({ action: 'new', id }, dir, deps);
}

function repo(): { readonly dir: string } {
  return { dir: tempDir() };
}

function text(outcome: { content: readonly { type: string; text?: string }[] }): string {
  return outcome.content.map((part) => part.text ?? '').join('\n');
}

const running = (): 'running' => 'running';
const ended = (): 'ended' => 'ended';

/** busyIn に渡すその unit の開始行 */
function aStart(overrides: Partial<RunRecord> = {}): RunRecord {
  return aRunRecord({ worktree: '2-b', pid: process.pid, started: 1, ...overrides });
}

describe('consult_worktree', () => {
  it('(happy) new → id / branch / path / base を返す', async () => {
    const { dir } = repo();
    const fake = createWorktreeGit();
    const deps = depsFor(fake);
    const id = '2-b';
    const outcome = await aNewWorktree(dir, deps, id);
    const body = text(outcome);

    expect(body).toContain(`id: ${id}`);
    expect(body).toContain(`branch: ${branchFor(id)}`);
    expect(body).toContain('base: HEAD');
    expect(body).toMatch(/path: .*2-b\/wt/);
  });

  it('(error) new で id がない → 投げる', async () => {
    const { dir } = repo();
    const fake = createWorktreeGit();
    const deps = depsFor(fake);
    await expect(call({ action: 'new' }, dir, deps)).rejects.toThrow(/needs an id/);
  });

  it('(empty) list で 1 つもない → そう言う', async () => {
    const { dir } = repo();
    const fake = createWorktreeGit();
    const deps = depsFor(fake);
    expect(text(await call({ action: 'list' }, dir, deps))).toContain('ワークツリーは無い');
  });

  it('(happy) list → 作ったものを出す', async () => {
    const { dir } = repo();
    const fake = createWorktreeGit();
    const deps = depsFor(fake);
    await aNewWorktree(dir, deps);
    expect(text(await call({}, dir, deps))).toContain(branchFor('2-b'));
  });

  it('(boundary) 変更の残る worktree → list は changed、remove は dirty で断る', async () => {
    const { dir } = repo();
    const fake = createWorktreeGit();
    const deps = depsFor(fake);
    await aNewWorktree(dir, deps);
    const row = findWorktree(dir, deps, '2-b');
    fake.makeDirty(row?.path ?? '');

    expect(text(await call({ action: 'list' }, dir, deps))).toContain('(changed)');
    const outcome = await call({ action: 'remove', id: '2-b' }, dir, deps);
    expect(text(outcome)).toContain('変更が残っている');
    expect(outcome.details['outcome']).toBe('dirty');
  });

  it('(error) worktree remove が失敗 → 投げる', async () => {
    const { dir } = repo();
    const fake = createWorktreeGit();
    const deps = depsFor(fake);
    await aNewWorktree(dir, deps);
    fake.fail('worktree remove');
    await expect(call({ action: 'remove', id: '2-b' }, dir, deps)).rejects.toThrow(
      /could not remove the worktree/,
    );
  });

  it('(error) for-each-ref が失敗 → remove は投げる', async () => {
    const { dir } = repo();
    const fake = createWorktreeGit();
    const deps = depsFor(fake);
    await aNewWorktree(dir, deps);
    fake.fail('for-each-ref');
    await expect(call({ action: 'remove', id: '2-b' }, dir, deps)).rejects.toThrow(
      /could not list the orphan branches/,
    );
  });

  it('(error) 知らない action → 投げる', async () => {
    const { dir } = repo();
    const fake = createWorktreeGit();
    const deps = depsFor(fake);
    await expect(call({ action: 'drop', id: '2-b' }, dir, deps)).rejects.toThrow(/unknown action/);
  });
});

describe('busyIn', () => {
  const quiet = [
    { given: '終わりのある記録', records: [aStart({ ended: 2, state: 'done' })], check: undefined },
    { given: 'ended の check', records: [aStart({ startToken: START_TOKEN })], check: ended },
  ];

  it('(happy) 終わりのない記録と running の check → 走っている', () => {
    expect(busyIn([aStart({ startToken: START_TOKEN })], running)).toBe(true);
  });

  it.each(quiet)('(boundary) $given → 走っていない', ({ records, check }) => {
    expect(busyIn(records, check)).toBe(false);
  });
});

describe('removeText', () => {
  const id = '2-b';
  const branch = branchFor(id);

  /** 未マージのブランチ 1 つだけを持つ掃除の結果 */
  function keptBy(outcome: 'removed' | 'missing' | 'dirty') {
    return removeText(id, {
      outcome,
      cleanup: { pruned: [], branches: [{ state: 'kept', branch, reason: 'unmerged' }] },
    });
  }

  it('(happy) 消した worktree とブランチ → ブランチも消したと言う', () => {
    expect(
      removeText(id, {
        outcome: 'removed',
        cleanup: { pruned: [], branches: [{ state: 'removed', branch }] },
      }),
    ).toContain('ブランチも消した');
  });

  it.each([
    {
      given: '消した worktree',
      outcome: 'removed' as const,
      expected: 'ブランチは未マージなので残した',
    },
    {
      given: '無い worktree',
      outcome: 'missing' as const,
      expected: `残したブランチ（未マージ）: ${branch}`,
    },
  ])('(boundary) $given と未マージのブランチ → 残したと言う', ({ outcome, expected }) => {
    expect(keptBy(outcome)).toContain(expected);
  });

  it('(boundary) 変更が残る断りと掃除したブランチ → 消したブランチを言う', () => {
    expect(
      removeText(id, {
        outcome: 'dirty',
        cleanup: { pruned: [], branches: [{ state: 'removed', branch: 'consult/9-merged' }] },
      }),
    ).toContain('消したブランチ: consult/9-merged');
  });
});
