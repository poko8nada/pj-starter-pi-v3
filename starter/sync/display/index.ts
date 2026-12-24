// 同期の計画と結果を表示の行にする（副作用なし）。
import type { Diff } from '../diff/index.ts';

/** どちらへ運ぶか */
export type Direction = 'pull' | 'push';

/** 同期中に起きたコピー失敗 */
export interface CopyFailure {
  readonly path: string;
  readonly reason: string;
}

/** 表示に使う材料 */
export interface DisplayPlan {
  readonly starter: string;
  readonly root: string;
  readonly diff: Diff;
  readonly install: string | null;
  readonly run: boolean;
  readonly copied?: readonly string[];
  readonly failure?: CopyFailure;
}

const MISSING_NOTE = 'these patterns matched nothing in the source.';
const COPY_NOTE = 'these files are new or different and will be copied.';
const COPIED_NOTE = 'these files were copied.';
const NOT_COPIED_LINE = 'not copied: sync stopped because some patterns matched nothing.';
const DRY_RUN_LINE = 'dry run. Add --run to copy.';

/** 向きの行を作る */
function directionLine(direction: Direction, plan: DisplayPlan): string {
  return direction === 'pull'
    ? `pull: ${plan.starter} → ${plan.root}`
    : `push: ${plan.root} → ${plan.starter}`;
}

/** 同期先のルートを返す */
function destinationRoot(direction: Direction, plan: DisplayPlan): string {
  return direction === 'pull' ? plan.root : plan.starter;
}

/** インストールを案内すべきか */
function shouldAnnounceInstall(direction: Direction, plan: DisplayPlan): boolean {
  if (plan.install === null || plan.diff.missing.length > 0) {
    return false;
  }
  const packagePath = '.pi/package.json';
  if (plan.run) {
    return (
      plan.failure === undefined &&
      (plan.copied ?? []).includes(packagePath) &&
      destinationRoot(direction, plan) !== ''
    );
  }
  return plan.diff.copy.includes(packagePath);
}

/** 区画の行（0 件なら none）を作る */
function sectionLines(name: string, note: string, values: readonly string[]): readonly string[] {
  if (values.length === 0) {
    return [`${name}: none`];
  }
  return [`${name} (${values.length}): ${note}`, ...values.map((value) => `  ${value}`)];
}

/**
 * 表示の行を作る。
 * 不足があればコピー中止を伝え、実行時は完了件数と失敗を予定と別に示す。
 */
export function formatLines(direction: Direction, plan: DisplayPlan): readonly string[] {
  const lines: string[] = [directionLine(direction, plan)];
  if (shouldAnnounceInstall(direction, plan) && plan.install !== null) {
    const at = destinationRoot(direction, plan);
    lines.push(`install: ${plan.install} — run \`pnpm install\` at ${at} after copying.`);
  }
  lines.push(...sectionLines('missing', MISSING_NOTE, plan.diff.missing));
  lines.push(...sectionLines('copy', COPY_NOTE, plan.diff.copy));
  if (plan.diff.missing.length > 0) {
    lines.push(NOT_COPIED_LINE);
    return lines;
  }
  if (plan.copied !== undefined) {
    if (plan.copied.length === 0) {
      lines.push('copied (0): none');
    } else {
      lines.push(`copied (${plan.copied.length}): ${COPIED_NOTE}`);
      lines.push(...plan.copied.map((value) => `  ${value}`));
    }
  }
  if (plan.failure !== undefined) {
    lines.push(`failed: ${plan.failure.path} — ${plan.failure.reason}`);
  }
  if (!plan.run && plan.diff.copy.length > 0) {
    lines.push(DRY_RUN_LINE);
  }
  return lines;
}
