import type { git } from '../../../../lib/git-env.mjs';
import { changedLines, judgeRange, type ChangedLines } from './judge.ts';

export interface GitIo {
  readonly root: string;
  readonly git: (cwd: string, args: readonly string[]) => ReturnType<typeof git>;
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
  const diff = io.git(io.root, ['diff', '--name-only', '-z', '--no-renames', `${since}..HEAD`]);
  if (diff.status !== 0) {
    return { kind: 'notRun', reason: `git diff failed: ${oneLine(diff.stderr)}` };
  }
  const files = diff.stdout.split('\0').filter(Boolean);
  if (!verify && !files.some(applicable)) return { kind: 'skipped' };
  const changes = new Map<string, readonly ChangedLines[]>();
  for (const file of files) {
    const patch = io.git(io.root, [
      'diff',
      '--no-color',
      '--no-ext-diff',
      '--no-textconv',
      '--no-renames',
      '-U0',
      `${since}..HEAD`,
      '--',
      `:(literal)${file}`,
    ]);
    if (patch.status !== 0) {
      return { kind: 'notRun', reason: `git diff failed: ${file}: ${oneLine(patch.stderr)}` };
    }
    changes.set(file, changedLines(patch.stdout));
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
  const parent = io.git(io.root, ['rev-parse', '--verify', `${first}^`]);
  if (parent.status !== 0) {
    return {
      kind: 'notRun',
      reason: `the parent of the first todo commit is not found: ${oneLine(parent.stderr)}`,
    };
  }
  const since = parent.stdout.trim();
  const log = io.git(io.root, ['log', '--format=%H', `${since}..HEAD`]);
  if (log.status !== 0) {
    return { kind: 'notRun', reason: `git log failed: ${oneLine(log.stderr)}` };
  }
  const status = io.git(io.root, [
    'status',
    '--porcelain',
    '-z',
    '--no-renames',
    '--untracked-files=all',
  ]);
  if (status.status !== 0) {
    return { kind: 'notRun', reason: `git status failed: ${oneLine(status.stderr)}` };
  }
  return judgeRange({
    recorded,
    parent: since,
    history: linesOf(log.stdout),
    changes: status.stdout
      .split('\0')
      .filter(Boolean)
      .map((entry) => entry.slice(3)),
  });
}

/**
 * 出力を行に分ける。
 * @param text 出力
 * @returns 空でない行
 */
function linesOf(text: string): readonly string[] {
  return text.split('\n').filter((line) => line !== '');
}

/**
 * 1 行にまとめる。
 * @param text まとめる文字列
 * @returns 改行を空白にした文字列
 */
function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}
