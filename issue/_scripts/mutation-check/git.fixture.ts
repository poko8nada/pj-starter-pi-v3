import type { ChangedLines } from '../../../tooling/git/index.ts';
import type { MutationGit } from './range/git.ts';

export const PARENT = '1111111';

export type GitOperation =
  | 'parentCommit'
  | 'commitsSince'
  | 'workingChanges'
  | 'diffFiles'
  | 'diffChangedLines';

export interface GitState {
  readonly extraCommit?: string;
  readonly files?: readonly string[];
  readonly changes?: readonly string[];
  readonly failOn?: GitOperation;
  readonly failReason?: string;
  readonly onCommitsSince?: () => void;
}

export interface FakeMutationGit {
  readonly git: MutationGit;
}

const LINES: ReadonlyMap<string, readonly ChangedLines[]> = new Map([
  ['lib/a.ts', [{ first: 5, last: 5 }]],
  ['lib/b.ts', [{ first: 4, last: 4 }]],
]);

/** Git を起動せず、変異検査が使う操作の結果だけを返す偽物である。 */
export function mutationGit({
  extraCommit = '',
  files = ['lib/a.ts', 'lib/b.ts'],
  changes = [],
  failOn,
  failReason = 'fatal: repository error',
  onCommitsSince,
}: GitState = {}): FakeMutationGit {
  const fail = () => ({ kind: 'failed' as const, reason: failReason });
  const git: MutationGit = {
    parentCommit: () => (failOn === 'parentCommit' ? fail() : { kind: 'resolved', commit: PARENT }),
    commitsSince: () => {
      onCommitsSince?.();
      if (failOn === 'commitsSince') {
        return fail();
      }
      const commits = [extraCommit, 'bbbbbbb', 'aaaaaaa'].filter((commit) => commit !== '');
      return { kind: 'listed', commits };
    },
    workingChanges: () =>
      failOn === 'workingChanges' ? fail() : { kind: 'listed', files: changes },
    diffFiles: () => (failOn === 'diffFiles' ? fail() : { kind: 'listed', files }),
    diffChangedLines: (_repo, _since, file) => {
      if (failOn === 'diffChangedLines') {
        return fail();
      }
      return { kind: 'ready', lines: LINES.get(file) ?? [{ first: 1, last: 1 }] };
    },
  };
  return { git };
}
