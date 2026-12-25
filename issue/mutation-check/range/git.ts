import type { ChangedLines, Git as GitOperations } from '../../../tooling/git/index.ts';
import { judgeRange } from './judge.ts';

/** 変異検査が使う Git の公開操作である。 */
export type MutationGit = Pick<
  GitOperations,
  'parentCommit' | 'commitsSince' | 'workingChanges' | 'diffFiles' | 'diffChangedLines'
>;

export interface GitIo {
  readonly root: string;
  readonly git: MutationGit;
}

type Diff =
  | { readonly kind: 'ready'; readonly changes: ReadonlyMap<string, readonly ChangedLines[]> }
  | { readonly kind: 'skipped' }
  | { readonly kind: 'notRun'; readonly reason: string };

export function diffOf(
  io: GitIo,
  since: string,
  applicable: (file: string) => boolean,
  verify: boolean,
): Diff {
  const diff = io.git.diffFiles(io.root, since);
  if (diff.kind === 'failed') {
    return { kind: 'notRun', reason: `git diff failed: ${oneLine(diff.reason)}` };
  }
  const files = diff.files.filter(applicable);
  if (!verify && files.length === 0) {
    return { kind: 'skipped' };
  }
  const changes = new Map<string, readonly ChangedLines[]>();
  for (const file of files) {
    const patch = io.git.diffChangedLines(io.root, since, file);
    if (patch.kind === 'failed') {
      return { kind: 'notRun', reason: `git diff failed: ${file}: ${oneLine(patch.reason)}` };
    }
    changes.set(file, patch.lines);
  }

  return { kind: 'ready', changes };
}

/**
 * 記録と履歴と作業ツリーから、比較起点を決める。
 * @param io 実行の受け皿
 * @param recorded 記録された Todo と Actions のコミット
 * @returns 比較起点、または実行しない理由
 */
export function decide(io: GitIo, recorded: readonly string[]): ReturnType<typeof judgeRange> {
  const first = recorded[0];
  if (first === undefined) {
    return { kind: 'notRun', reason: 'the issue has no todo' };
  }
  const parent = io.git.parentCommit(io.root, first);
  if (parent.kind === 'failed') {
    return {
      kind: 'notRun',
      reason: `the parent of the first todo commit is not found: ${oneLine(parent.reason)}`,
    };
  }
  const since = parent.commit;
  const log = io.git.commitsSince(io.root, since);
  if (log.kind === 'failed') {
    return { kind: 'notRun', reason: `git log failed: ${oneLine(log.reason)}` };
  }
  const status = io.git.workingChanges(io.root);
  if (status.kind === 'failed') {
    return { kind: 'notRun', reason: `git status failed: ${oneLine(status.reason)}` };
  }
  return judgeRange({
    recorded,
    parent: since,
    history: log.commits,
    changes: status.files,
  });
}

/**
 * 1 行にまとめる。
 * @param text まとめる文字列
 * @returns 改行を空白にした文字列
 */
function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}
