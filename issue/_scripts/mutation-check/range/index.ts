import { matchesGlob } from 'node:path';
import config from '../../../../mutator.config.ts';
import { decide, diffOf, type GitIo } from './git.ts';
import { recordedCommits, todosOf, type ChangedLines } from './judge.ts';
export type { GitIo } from './git.ts';
export type { ChangedLines } from './judge.ts';

type Scope =
  | {
      readonly kind: 'ready';
      readonly since: string;
      readonly changes: ReadonlyMap<string, readonly ChangedLines[]>;
    }
  | { readonly kind: 'skipped' }
  | { readonly kind: 'notRun'; readonly reason: string };

/** テストとその補助コードは変異させないが、変更時の再評価には必要。 */
function applicable(file: string): boolean {
  if (!config.include) return true;
  if (!config.include.some((pattern) => matchesGlob(file, pattern))) return false;
  if (/(^|\/)(__tests__|test)\/|\.(test|spec|fixture)\./.test(file)) return true;
  return !config.exclude?.some((pattern) => matchesGlob(file, pattern));
}

interface RecordInput {
  readonly commits: readonly string[];
  readonly since: string | null;
}
export function scopeOf(io: GitIo, body: string, record: RecordInput, verify: boolean): Scope {
  const recorded = recordedCommits(todosOf(body));
  if (recorded.kind === 'notRun') return recorded;
  const range = decide(io, [...recorded.commits, ...record.commits]);
  if (range.kind === 'notRun') return range;
  if (record.since !== null && record.since !== range.since) {
    return { kind: 'notRun', reason: 'Verify must use the same Since as Check' };
  }

  const diff = diffOf(io, range.since, applicable, verify);
  return diff.kind === 'ready' ? { ...range, changes: diff.changes } : diff;
}
