import type { Mode } from '../../../../harness.config.ts';
import type { ChangedLines } from '../../../../tooling/git/index.ts';
import { classifyFile } from '../../../../tooling/mutator/index.ts';
import { decide, diffOf, type GitIo } from './git.ts';
import { recordedCommits, todosOf } from './judge.ts';
export type { GitIo } from './git.ts';
export type { ChangedLines } from '../../../../tooling/git/index.ts';

/** モードを含む実行の受け皿。 */
export interface ScopeIo extends GitIo {
  readonly mode: Mode;
}

type Scope =
  | {
      readonly kind: 'ready';
      readonly since: string;
      readonly changes: ReadonlyMap<string, readonly ChangedLines[]>;
    }
  | { readonly kind: 'skipped' }
  | { readonly kind: 'notRun'; readonly reason: string };

/** 変異または変更時の再評価の対象か判定する。 */
function applicable(file: string, mode: Mode): boolean {
  return classifyFile(file, mode) !== 'outside';
}

interface RecordInput {
  readonly commits: readonly string[];
  readonly since: string | null;
}
export function scopeOf(io: ScopeIo, body: string, record: RecordInput, verify: boolean): Scope {
  const recorded = recordedCommits(todosOf(body));
  if (recorded.kind === 'notRun') return recorded;
  const range = decide(io, [...recorded.commits, ...record.commits]);
  if (range.kind === 'notRun') return range;
  if (record.since !== null && record.since !== range.since) {
    return { kind: 'notRun', reason: 'Verify must use the same Since as Check' };
  }

  const diff = diffOf(io, range.since, (file) => applicable(file, io.mode), verify);
  return diff.kind === 'ready' ? { ...range, changes: diff.changes } : diff;
}
