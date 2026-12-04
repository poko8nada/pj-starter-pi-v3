import { asArgRunner, createFakeGit } from '../../../../test/fake-git.fixture.ts';
import { describe, expect, it } from 'vitest';
import {
  commitInWorktree,
  commitMessage,
  compose,
  parseCommitRequest,
  type CommitResult,
} from './commit.ts';

// worktree とリポジトリを実際に作る検査はここでは扱わない（`consult_worktree` の検査が実もので見る）。
// ここは「3 つの結果」と「メッセージの型」と「引数の面」を、差し替えた git で試す。

/** 状態を持つ偽 git。呼ばれた引数を覚えて、決めた出力を返す */
function fakeGit(options: { status?: number; output?: string; head?: string; dirty?: boolean }) {
  const calls: string[][] = [];
  const fake = createFakeGit((_cwd, args) => {
    calls.push([...args]);
    if (args[0] === 'status') {
      return { status: 0, stdout: options.dirty === true ? ' M a.ts\n' : '', stderr: '' };
    }
    if (args[0] === 'commit') {
      return {
        status: options.status ?? 0,
        stdout: options.output ?? '',
        stderr: options.output ?? '',
      };
    }
    if (args[0] === 'rev-parse') {
      return { status: 0, stdout: `${options.head ?? 'abc123'}\n`, stderr: '' };
    }
    return { status: 0, stdout: '', stderr: '' };
  });
  return { git: asArgRunner(fake), calls };
}

/** 変更のある worktree で、コミットが通る git */
function cleanGit(head = 'a1b2c3') {
  return fakeGit({ dirty: true, head });
}

describe('commitInWorktree', () => {
  it('(happy) 変更のある worktree → committed と、そのハッシュが HEAD', () => {
    const id = '2-a';
    const head = 'deadbee';
    const { git } = cleanGit(head);
    expect(commitInWorktree(git, id)).toEqual({ kind: 'committed', hash: head });
  });

  it('(empty) 変更がない → no change', () => {
    const id = '2-a';
    const { git } = fakeGit({ dirty: false });
    expect(commitInWorktree(git, id)).toEqual({ kind: 'no-change' });
  });

  it('(error) フックが拒む → rejected と出力を返す', () => {
    const id = '2-a';
    const output = 'hooks: tests failed';
    const rejected = fakeGit({ dirty: true, status: 1, output });
    expect(commitInWorktree(rejected.git, id)).toEqual({ kind: 'rejected', output });
  });

  it('(happy) 変更のある worktree → commit のメッセージは commitMessage の文', () => {
    const id = '2-a';
    const { git, calls } = cleanGit();
    commitInWorktree(git, id);
    const commit = calls.find((args) => args[0] === 'commit');
    expect(commit?.[2]).toBe(commitMessage(id));
  });
});

describe('compose', () => {
  const hash = 'abc';
  const output = 'ng';
  const composed = [
    { given: 'no-change', outcome: { kind: 'no-change' }, expected: 'no change' },
    { given: 'committed', outcome: { kind: 'committed', hash }, expected: `committed: ${hash}` },
    { given: 'rejected', outcome: { kind: 'rejected', output }, expected: `rejected: ${output}` },
  ] satisfies ReadonlyArray<{
    readonly given: string;
    readonly outcome: CommitResult;
    readonly expected: string;
  }>;

  it.each(composed)('(happy) $given の結果 → 1 行にする', ({ outcome, expected }) => {
    expect(compose(outcome)).toBe(expected);
  });
});

describe('parseCommitRequest', () => {
  const requests = [
    { given: 'worktree がない', args: {} },
    { given: 'worktree が空白だけ', args: { worktree: '  ' } },
  ];

  it.each(requests)('(error) $given → 使い方つきで投げる', ({ args }) => {
    expect(() => parseCommitRequest(args)).toThrow(/worktree is required/);
  });
});
