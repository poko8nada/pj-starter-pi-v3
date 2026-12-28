// 同期の計画と結果を表示の行にする（副作用なし）。
import type { Diff } from '../diff/index.ts';

/** どちらへ運ぶか */
export type Direction = 'pull' | 'push';

/** 同期中に起きたコピー失敗 */
export interface CopyFailure {
  readonly path: string;
  readonly reason: string;
}

/** 表示の共通材料 */
interface DisplayBase {
  readonly starter: string;
  readonly root: string;
  readonly diff: Diff;
  readonly run: boolean;
}

/** 計画だけを表示する状態 */
export interface PlannedDisplayPlan extends DisplayBase {
  readonly outcome: 'planned';
}

/** コピー完了を表示する状態 */
export interface CopiedDisplayPlan extends DisplayBase {
  readonly outcome: 'copied';
  readonly copied: readonly string[];
}

/** 途中失敗を表示する状態 */
export interface FailedDisplayPlan extends DisplayBase {
  readonly outcome: 'failed';
  readonly copied: readonly string[];
  readonly failure: CopyFailure;
  /** 同期先の `.pi/package.json` が同期元と同じ内容になっているか */
  readonly packageReady: boolean;
}

/** 表示に使う材料 */
export type DisplayPlan = PlannedDisplayPlan | CopiedDisplayPlan | FailedDisplayPlan;

/** 依存定義のパス */
const PACKAGE_PATH = '.pi/package.json';

/** 同期先の `.pi/package.json` が同期元と同じ内容か。判定できない場合は false */
export function packageSynchronized(isSame: (path: string) => boolean): boolean {
  try {
    return isSame(PACKAGE_PATH);
  } catch {
    return false;
  }
}
const INSTALL_TARGET = '.pi';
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
function shouldAnnounceInstall(plan: DisplayPlan): boolean {
  if (plan.run) {
    if (plan.outcome === 'copied') {
      return plan.copied.includes(PACKAGE_PATH);
    }
    if (plan.outcome === 'failed') {
      return plan.packageReady || plan.copied.includes(PACKAGE_PATH);
    }
  }
  if (plan.diff.missing.length > 0) {
    return false;
  }
  return plan.diff.copy.includes(PACKAGE_PATH);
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
  if (shouldAnnounceInstall(plan)) {
    const at = destinationRoot(direction, plan);
    lines.push(`install: ${INSTALL_TARGET} — run \`pnpm install\` at ${at} after copying.`);
  }
  lines.push(...sectionLines('missing', MISSING_NOTE, plan.diff.missing));
  lines.push(...sectionLines('copy', COPY_NOTE, plan.diff.copy));
  if (plan.diff.missing.length > 0) {
    lines.push(NOT_COPIED_LINE);
    return lines;
  }
  if (plan.outcome === 'copied' || plan.outcome === 'failed') {
    if (plan.copied.length === 0) {
      lines.push('copied (0): none');
    } else {
      lines.push(`copied (${plan.copied.length}): ${COPIED_NOTE}`);
      lines.push(...plan.copied.map((value) => `  ${value}`));
    }
  }
  if (plan.outcome === 'failed') {
    lines.push(`failed: ${plan.failure.path} — ${plan.failure.reason}`);
  }
  if (!plan.run && plan.diff.copy.length > 0) {
    lines.push(DRY_RUN_LINE);
  }
  return lines;
}
