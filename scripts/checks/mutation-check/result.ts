/**
 * mutator の実行結果を、記録できる 3 つの状態に判定する。
 *
 * 「実行結果」「対象なし」「実行エラー」を分ける。mutator が未導入なら、何も調べていないのに
 * 「対象なし」と見せないよう、手動セットアップを要する実行エラーにする。
 */

/** mutator の終了コード。出典は同梱の `skills/mutator/SKILL.md`。 */
const EXIT = {
  ok: 0,
  failure: 1,
  gate: 2,
  testsFailed: 4,
} as const;

/** 実行エラーに添える stderr の行数。全部渡すと、記録がスタックで埋まる。 */
const DETAIL_LINES = 20;

/** agent レポートの 1 件の指摘 */
export interface AgentGap {
  /** 変異の key。accept に使う */
  readonly key: string;
  /** gap の理由（`notDetected`・`notInfected`・`notReached`） */
  readonly reason: string;
  /** 差分の外にあるが、以前に殺していたテストが無くなったため再検査したもの */
  readonly recheck?: boolean;
  /** リポジトリのルートからのパス */
  readonly file: string;
  /** 1 始まりの行 */
  readonly line: number;
  readonly original: string;
  readonly replacement: string;
}

/** 変異が選ばれた理由 */
export interface SelectionReason {
  readonly key: string;
  /** その変異を選んだテストの ID */
  readonly tests: readonly string[];
}

/** agent レポートのうち、判定と記録に使う部分 */
export interface AgentReport {
  /** 状態ごとの件数。合計が報告された変異の数になる */
  readonly counts: Readonly<Record<string, number>>;
  readonly gaps: readonly AgentGap[];
  /** テストの変更を根拠に選ばれた変異。無ければ空 */
  readonly selectionReasons: readonly SelectionReason[];
}

/** mutator が入っているか */
export type Dependency = { readonly kind: 'present' } | { readonly kind: 'missing' };

/** 1 回の実行の終わり方 */
export interface MutatorRun {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}

/** 実行の判定 */
export type Judgement =
  | { readonly kind: 'result'; readonly report: AgentReport }
  | { readonly kind: 'noTargets' }
  | {
      readonly kind: 'error';
      readonly cause: 'missing' | 'testsFailed' | 'failed' | 'noReport';
      readonly reason: string;
      readonly detail: string;
    };

/**
 * 実行を判定する。
 * @param dependency mutator の有無
 * @param run 実行の終わり方
 * @returns 実行結果・対象なし・実行エラーのどれか
 */
export function judge(dependency: Dependency, run: MutatorRun): Judgement {
  if (dependency.kind === 'missing') {
    return {
      kind: 'error',
      cause: 'missing',
      reason: 'mutator is not installed',
      detail: 'run `pnpm add -D @mizchi/mutator` at the root, then try again',
    };
  }
  if (run.exitCode === EXIT.testsFailed) {
    return {
      kind: 'error',
      cause: 'testsFailed',
      reason: 'the tests fail before any mutant is added',
      detail: tail(run.stderr),
    };
  }
  if (run.exitCode !== EXIT.ok && run.exitCode !== EXIT.gate) {
    return {
      kind: 'error',
      cause: 'failed',
      reason: `mutator exited with ${run.exitCode}`,
      detail: tail(run.stderr),
    };
  }
  const report = parseReport(run.stdout);
  if (report === null) {
    return {
      kind: 'error',
      cause: 'noReport',
      reason: 'mutator printed no agent report',
      detail: tail(run.stderr),
    };
  }
  if (emptyCounts(report.counts)) {
    return { kind: 'noTargets' };
  }
  return { kind: 'result', report };
}

/**
 * 件数が 1 つもないか返す。
 * @param counts 状態ごとの件数
 * @returns 1 件もなければ true
 */
function emptyCounts(counts: Readonly<Record<string, number>>): boolean {
  return Object.keys(counts).length === 0;
}

/**
 * 最後の数行だけを残す。
 * @param text 実行の stderr
 * @returns 空でない行の末尾。無ければ空文字
 */
function tail(text: string): string {
  const lines = text.split('\n').filter((line) => line.trim() !== '');
  return lines.slice(-DETAIL_LINES).join('\n');
}

/**
 * agent レポートを読む。
 * @param stdout 実行の stdout
 * @returns 読めたレポート。JSON でない、または形が違えば null
 */
function parseReport(stdout: string): AgentReport | null {
  let value: unknown;
  try {
    value = JSON.parse(stdout);
  } catch {
    return null;
  }
  if (!isRecord(value)) {
    return null;
  }
  const counts = toCounts(value.counts);
  if (counts === null) {
    return null;
  }
  if (!Array.isArray(value.gaps)) {
    return null;
  }
  const gaps: AgentGap[] = [];
  for (const entry of value.gaps) {
    const gap = toGap(entry);
    if (gap === null) {
      return null;
    }
    gaps.push(gap);
  }
  const selectionReasons = toReasons(value.selectionReasons);
  if (selectionReasons === null) {
    return null;
  }
  return { counts, gaps, selectionReasons };
}

/**
 * 選ばれた理由を読む。
 * @param value 確かめる値
 * @returns 理由。無ければ空配列。形が違えば null
 */
function toReasons(value: unknown): readonly SelectionReason[] | null {
  if (value === undefined) {
    return [];
  }
  if (!Array.isArray(value)) {
    return null;
  }
  const reasons: SelectionReason[] = [];
  for (const entry of value) {
    if (!isRecord(entry) || typeof entry.key !== 'string' || !Array.isArray(entry.tests)) {
      return null;
    }
    const tests: string[] = [];
    for (const test of entry.tests) {
      if (typeof test !== 'string') {
        return null;
      }
      tests.push(test);
    }
    reasons.push({ key: entry.key, tests });
  }
  return reasons;
}

/**
 * オブジェクトか返す。
 * @param value 確かめる値
 * @returns 配列でないオブジェクトなら true
 */
function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * 状態ごとの件数を読む。
 * @param value 確かめる値
 * @returns 件数。形が違えば null
 */
function toCounts(value: unknown): Readonly<Record<string, number>> | null {
  if (!isRecord(value)) {
    return null;
  }
  const counts: Record<string, number> = {};
  for (const [key, count] of Object.entries(value)) {
    if (typeof count !== 'number') {
      return null;
    }
    counts[key] = count;
  }
  return counts;
}

/**
 * 指摘を 1 件読む。
 * @param value 確かめる値
 * @returns 指摘。形が違えば null
 */
function toGap(value: unknown): AgentGap | null {
  if (!isRecord(value)) {
    return null;
  }
  const { key, gap: reason, recheck, file, line, original, replacement } = value;
  if (
    typeof key !== 'string' ||
    typeof reason !== 'string' ||
    typeof file !== 'string' ||
    typeof line !== 'number' ||
    typeof original !== 'string' ||
    typeof replacement !== 'string'
  ) {
    return null;
  }
  return {
    key,
    reason,
    ...(recheck === true ? { recheck: true } : {}),
    file,
    line,
    original,
    replacement,
  };
}
