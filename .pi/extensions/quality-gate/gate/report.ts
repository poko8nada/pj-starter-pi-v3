import {
  DEFAULT_MAX_BYTES,
  DEFAULT_MAX_LINES,
  truncateHead,
} from '@earendil-works/pi-coding-agent';

/** 検査の結果である。`interrupted` は実行が中断したか出力が切り詰められ、違反の有無を判断できなかったことを表す。 */
export type CheckStatus = 'passed' | 'violated' | 'interrupted';

/** 1 つのチェックの実行結果である。 */
export interface CheckOutcome {
  readonly label: string;
  readonly status: CheckStatus;
  readonly output: string;
}

/** チェック実行の結果と実際に検査したファイルである。 */
export interface CheckRun {
  readonly outcomes: readonly CheckOutcome[];
  /** 検査対象から外れたファイルである（削除済み、または git 管理外）。 */
  readonly skipped: readonly string[];
}

/** 検査の対象になったファイルである（相対パス）。 */
interface TouchedFiles {
  /** 変更したファイルである。 */
  readonly relativePaths: readonly string[];
  /** 検査対象から外れたファイルである。 */
  readonly skippedPaths: readonly string[];
}

/** 失敗レポートを組み立てるための入力である。 */
export interface GateFailureReport extends TouchedFiles {
  readonly outcomes: readonly CheckOutcome[];
  readonly attempt: number;
  readonly maxAttempts: number;
  readonly isFinalAttempt: boolean;
}

/** 早期検査の通知を組み立てるための入力である。 */
export interface EarlyReport extends TouchedFiles {
  readonly outcomes: readonly CheckOutcome[];
}

/** 実行不能だけの最終報告を組み立てるための入力である。 */
export interface CouldNotRunReport extends TouchedFiles {
  readonly outcomes: readonly CheckOutcome[];
}

/** 長すぎる出力を切り詰める。エラーは先頭に並ぶため先頭を残す。 */
function clipOutput(text: string): string {
  const trimmed = text.trim();
  if (trimmed.length === 0) {
    return '(no output)';
  }

  const result = truncateHead(trimmed, {
    maxLines: DEFAULT_MAX_LINES,
    maxBytes: DEFAULT_MAX_BYTES,
  });
  if (!result.truncated) {
    return result.content;
  }

  const omitted = result.totalLines - result.outputLines;
  return `${result.content}\n[output truncated: ${omitted} more line(s) omitted]`;
}

function formatCheckSection(outcome: CheckOutcome): string {
  let section: string;
  switch (outcome.status) {
    case 'passed':
      section = `### ${outcome.label}: ok`;
      break;
    case 'violated':
      section = `### ${outcome.label}: FAILED\n\`\`\`\n${clipOutput(outcome.output)}\n\`\`\``;
      break;
    case 'interrupted':
      section = `### ${outcome.label}: COULD NOT RUN\n\`\`\`\n${clipOutput(outcome.output)}\n\`\`\``;
      break;
  }
  return section;
}

/** 対象になったファイルと、検査から外れたファイルを並べる。見出しは早期検査と最終検査で異なる。 */
function formatTouched(report: TouchedFiles, scope: 'this turn' | 'this run'): string {
  const lines: string[] = [];
  if (report.relativePaths.length > 0) {
    lines.push(`Files touched in ${scope}:`, ...report.relativePaths);
  }
  if (report.skippedPaths.length > 0) {
    lines.push('', 'Skipped (deleted or git-ignored, not checked):', ...report.skippedPaths);
  }
  if (lines.length === 0) {
    lines.push(`Files touched in ${scope}: (none)`);
  }
  return lines.join('\n');
}

/**
 * LLM に渡す修復指示メッセージを組み立てる。
 * エージェント向けの文面のため英語で書く（日本語コメントは人間向けの補足である）。
 */
export function buildGateMessage(report: GateFailureReport): string {
  const violationLabels = report.outcomes
    .filter((outcome) => outcome.status === 'violated')
    .map((outcome) => outcome.label)
    .join(', ');
  const unrunLabels = report.outcomes
    .filter((outcome) => outcome.status === 'interrupted')
    .map((outcome) => outcome.label)
    .join(', ');
  const problemLabels =
    unrunLabels === '' ? violationLabels : `${violationLabels} (COULD NOT RUN: ${unrunLabels})`;

  const header = report.isFinalAttempt
    ? `[quality-gate] Final attempt (${report.attempt}/${report.maxAttempts}). These checks still did not pass: ${problemLabels}.`
    : `[quality-gate] Automatic checks did not pass (attempt ${report.attempt}/${report.maxAttempts}): ${problemLabels}.`;

  const body = report.outcomes.map(formatCheckSection).join('\n\n');

  const instructions = [
    'Fix the violations reported above.',
    ...(unrunLabels === ''
      ? []
      : [
          `The checks marked COULD NOT RUN (${unrunLabels}) are not violations; do not try to fix them.`,
        ]),
    'Run the checks yourself if you need more detail:',
    '  pnpm format / pnpm lint / pnpm suppression-check / pnpm typecheck:staged <files>',
    'Do not weaken, disable, or reconfigure the checks themselves.',
    'Do not delete the offending file just to make the checks pass - fix the real problem.',
    report.isFinalAttempt
      ? 'This is the last automatic retry. If it still fails, stop and report the remaining problems to the user.'
      : 'The full check suite runs again automatically after your next turn.',
  ].join('\n');

  return [header, '', formatTouched(report, 'this run'), '', body, '', instructions].join('\n');
}

/**
 * 実行不能だけが残った最終検査の報告を組み立てる。
 *
 * 違反と区別するため、違反の修正指示も試行回数も載せない。
 * エージェント向けの文面のため英語で書く。
 */
export function buildCouldNotRunMessage(report: CouldNotRunReport): string {
  const outcomes = report.outcomes.filter((outcome) => outcome.status === 'interrupted');
  const labels = outcomes.map((outcome) => outcome.label).join(', ');
  const header = `[quality-gate] Some checks could not run: ${labels}.`;
  const body = outcomes.map(formatCheckSection).join('\n\n');
  return [header, '', formatTouched(report, 'this run'), '', body].join('\n');
}

/**
 * 早期検査の違反を伝えるメッセージを組み立てる。
 *
 * 違反がなければ差し込むものはないため undefined を返す。
 * 実行できなかった検査も通知しない。エージェントには直せず、最終検査が改めて報告する。
 * エージェント向けの文面のため英語で書く。
 */
export function buildEarlyMessage(report: EarlyReport): string | undefined {
  const violated = report.outcomes.filter((outcome) => outcome.status === 'violated');
  if (violated.length === 0) {
    return undefined;
  }

  const labels = violated.map((outcome) => outcome.label).join(', ');
  const header = `[quality-gate] Early check did not pass: ${labels}.`;
  const body = violated.map(formatCheckSection).join('\n\n');
  const instructions = [
    'Fix the problems reported above before you continue.',
    'The full check suite (auto-fix, formatting, lint, suppression and typecheck) runs again when the run ends.',
    'Do not weaken, disable, or reconfigure the checks themselves.',
  ].join('\n');

  return [header, '', formatTouched(report, 'this turn'), '', body, '', instructions].join('\n');
}
