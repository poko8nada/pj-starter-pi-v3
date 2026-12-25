/**
 * product-ready の引数解析と、予定・結果の表示行を作る。
 *
 * 表示には初期化対象によらず共通の検査設定の変更と移行許可の削除を含める。
 */
import { MUTATOR_CONFIG_FILE, STARTER_FILE, VITEST_CONFIG_FILE } from './settings.ts';
import { isOnly, type Label, type Only } from './targets.ts';

/** 解析した引数 */
export interface Args {
  readonly run: boolean;
  readonly only: Only | undefined;
}

/** 表示に使う対象 1 件 */
export interface PlanEntry {
  readonly label: string;
  readonly at?: string;
}

/** 予定表示の入力 */
export interface PlanInput {
  readonly labels: readonly Label[];
  readonly entries: readonly PlanEntry[];
  readonly headings: readonly string[];
}

/** 実行の失敗 */
export interface RunFailure {
  readonly at: string;
  readonly reason: string;
}

/** 実行の結果 */
export type RunOutcome =
  | { readonly kind: 'completed'; readonly completed: readonly string[] }
  | {
      readonly kind: 'failed';
      readonly completed: readonly string[];
      readonly failure: RunFailure;
    };

/** 予定表示に必ず含める共通の行 */
const COMMON_LINES: readonly string[] = [
  `settings: ${VITEST_CONFIG_FILE}, ${MUTATOR_CONFIG_FILE}`,
  `permission: ${STARTER_FILE} will be removed after migration`,
];

/** `--only` の値を確かめる */
function onlyValue(value: string | undefined): Only {
  if (value === undefined || value === '') {
    throw new Error('missing a value for --only');
  }
  if (!isOnly(value)) {
    throw new Error(`invalid value for --only: ${value}`);
  }
  return value;
}

/**
 * 引数を解釈する。
 * @param argv `process.argv.slice(2)` の形
 * @returns 解析した引数
 */
export function parseArgs(argv: readonly string[]): Args {
  let run = false;
  let only: Only | undefined;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === undefined) {
      continue;
    }
    if (arg === '--run') {
      run = true;
      continue;
    }
    if (arg === '--only') {
      if (only !== undefined) {
        throw new Error('duplicate --only');
      }
      only = onlyValue(argv[index + 1]);
      index += 1;
      continue;
    }
    if (arg.startsWith('--only=')) {
      if (only !== undefined) {
        throw new Error('duplicate --only');
      }
      only = onlyValue(arg.slice('--only='.length));
      continue;
    }
    throw new Error(`unknown argument: ${arg}`);
  }
  return { run, only };
}

/**
 * 予定の表示行を作る。共通の検査設定の変更と移行許可の削除を先頭に置き、対象ごとの予定と見出しを続ける。
 * @param input 表示する内容
 * @returns 表示の行
 */
export function planLines(input: PlanInput): readonly string[] {
  const lines: string[] = [...COMMON_LINES];
  for (const item of input.labels) {
    const targets = input.entries.filter((entry) => entry.label === item.label);
    const listed = targets.filter((target) => target.at !== undefined);
    const detail = ` ${item.detail}`;
    if (targets.length === 0) {
      lines.push(`no ${item.label} to ${item.verb}`);
    } else if (listed.length === 0) {
      lines.push(`${item.label}:${detail}`);
    } else {
      lines.push(`${item.label} (${listed.length}):${detail}`);
      for (const target of listed) {
        if (target.at !== undefined) {
          lines.push(`  ${target.at}`);
        }
      }
    }
  }
  if (input.headings.length > 0) {
    lines.push(`headings: README headings to fill: ${input.headings.join(', ')}`);
  }
  return lines;
}

/**
 * 実行結果の表示行を作る。完了した処理と、失敗した箇所・理由を区別する。
 * @param outcome 実行の結果
 * @returns 表示の行
 */
export function resultLines(outcome: RunOutcome): readonly string[] {
  const lines = [
    outcome.completed.length === 0
      ? 'completed: none'
      : `completed: ${outcome.completed.join(', ')}`,
  ];
  if (outcome.kind === 'failed') {
    lines.push(`failed: ${outcome.failure.at}: ${outcome.failure.reason}`);
  }
  return lines;
}
