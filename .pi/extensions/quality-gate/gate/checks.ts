import { existsSync } from 'node:fs';
import { relative } from 'node:path';
import type { ExecResult } from '@earendil-works/pi-coding-agent';
import type { CheckOutcome, CheckRun, CheckStatus } from './report.ts';
import type { GitExec } from './targets.ts';
import { filterByExtensions } from './targets.ts';

/** 自動修正フェーズと検証フェーズのどちらである。 */
type Phase = 'fix' | 'verify';

/** 1 つのチェック定義である。配列順に実行する。 */
interface CheckSpec {
  readonly phase: Phase;
  readonly label: string;
  readonly script: string;
  /** スクリプトへ渡す固定フラグである。対象パスはこの後に連結する。 */
  readonly flags: readonly string[];
  /** 対象を選ぶ拡張子の種類である。`all` は絞らない。 */
  readonly targets: 'format' | 'lint' | 'all';
  /** 早期検査でも実行するかどうかである。早期検査は検証フェーズの検査だけを持つ。 */
  readonly early: boolean;
}

/**
 * 2 フェーズで構成し、配列順に実行する。
 *
 * フェーズ1（自動修正・失敗しても続行）:
 *   意味を変えないと証明できる変換だけを適用する。`curly` や `prefer-const` は直るが、
 *   `eqeqeq` や `no-unused-vars` のように意味判断が必要なものは変更されない。
 *   oxlint --fix は `{return 1;}` のように波括弧を崩すため、直後の format が必須である。
 *
 * フェーズ2（検証・ここで失敗を報告）:
 *   自動修正で直りきらなかった分だけを検出して LLM に渡す。
 */
const CHECK_SPECS: readonly CheckSpec[] = [
  {
    phase: 'fix',
    label: 'lint:fix',
    script: 'lint:fix',
    // 対象が ignore された場合の "No files found" を無害化する
    flags: ['--no-error-on-unmatched-pattern'],
    targets: 'lint',
    early: false,
  },
  {
    phase: 'fix',
    label: 'format',
    script: 'format',
    // 対象が ignore された場合に oxfmt が exit 2 で落ちるのを防ぐ
    flags: ['--no-error-on-unmatched-pattern'],
    targets: 'format',
    early: false,
  },
  {
    phase: 'verify',
    label: 'lint',
    script: 'lint',
    flags: ['--no-error-on-unmatched-pattern'],
    targets: 'lint',
    early: true,
  },
  {
    phase: 'verify',
    label: 'suppression',
    script: 'suppression-check',
    flags: [],
    targets: 'lint',
    early: false,
  },
  {
    phase: 'verify',
    label: 'git-check',
    script: 'git-check',
    flags: [],
    targets: 'lint',
    early: false,
  },
  {
    phase: 'verify',
    label: 'typecheck',
    script: 'typecheck:staged',
    flags: [],
    targets: 'all',
    early: true,
  },
];

export function toRelative(cwd: string, path: string): string {
  const rel = relative(cwd, path);
  return rel === '' ? path : rel;
}

/** コマンドを実行する窓口である。pnpm の `exec` と共通の Git 実行 `git` を、決まった形で受ける。 */
export interface ExecPort {
  exec(command: string, args: string[], options?: { cwd?: string }): Promise<ExecResult>;
  readonly git: GitExec;
}

/** 作業を行う場所である。`ExtensionContext` の `cwd` だけで足りる。 */
export interface Workdir {
  readonly cwd: string;
}

/**
 * チェック対象を確定する。
 * - 削除済みファイルは除外する（存在しないパスを渡すとツールが異常終了する）
 * - git 管理外（.gitignore 対象）も除外する（dist/ などで「対象なし」の誤検知になる）
 */
async function prepareTargets(
  pi: ExecPort,
  cwd: string,
  paths: readonly string[],
): Promise<{ checked: string[]; skipped: string[] }> {
  const existing = paths.filter((path) => existsSync(path));
  const deleted = paths.filter((path) => !existing.includes(path));
  if (existing.length === 0) {
    return { checked: [], skipped: deleted };
  }

  const result = await pi.git(cwd, ['check-ignore', '--', ...existing]);
  if (result.status !== 0) {
    // exit 1 = 無視されたファイルなし、128 = git 管理外。どちらも「除外なし」で扱う
    return { checked: existing, skipped: deleted };
  }

  const ignored = new Set(result.stdout.split('\n').filter((line) => line !== ''));
  return {
    checked: existing.filter((path) => !ignored.has(path)),
    skipped: [...deleted, ...existing.filter((path) => ignored.has(path))],
  };
}

/**
 * 検査の結果を分類する。
 * 中断した実行と切り詰められた出力では、違反の有無を判断できない。
 */
function classify(result: ExecResult): CheckStatus {
  if (result.killed || result.truncated) {
    return 'interrupted';
  }
  return result.code === 0 ? 'passed' : 'violated';
}

/** 1 つのチェックを実行する。対象がない場合は undefined を返す。 */
async function runCheck(
  pi: ExecPort,
  cwd: string,
  spec: CheckSpec,
  checked: readonly string[],
): Promise<CheckOutcome | undefined> {
  const paths = filterByExtensions(checked, spec.targets);
  if (spec.targets !== 'all' && paths.length === 0) {
    // 対象拡張子がない場合は、ツールが「対象なし」で異常終了するためスキップする。
    return undefined;
  }

  const result = await pi.exec('pnpm', ['run', spec.script, ...spec.flags, ...paths], { cwd });
  return {
    label: spec.label,
    status: classify(result),
    output: [result.stdout, result.stderr].filter((text) => text !== '').join('\n'),
  };
}

/** 渡した検査を配列順に実行し、検証フェーズの結果だけを返す。 */
async function runSpecs(
  pi: ExecPort,
  ctx: Workdir,
  targets: readonly string[],
  specs: readonly CheckSpec[],
): Promise<CheckRun> {
  const { checked, skipped } = await prepareTargets(pi, ctx.cwd, targets);
  const outcomes: CheckOutcome[] = [];

  for (const spec of specs) {
    // Reason: 修正してから検証する順序が仕様であり、並列にすると検証が修正前の状態を見る
    // oxlint-disable-next-line no-await-in-loop
    const outcome = await runCheck(pi, ctx.cwd, spec, checked);
    if (outcome === undefined) {
      continue;
    }
    if (spec.phase === 'verify') {
      outcomes.push(outcome);
    }
  }

  return { outcomes, skipped };
}

/**
 * 自動修正 → 検証の順に対象ファイルをチェックする。
 *
 * 自動修正フェーズの終了コードは無視する。修正しきれない違反が残ると非ゼロで終わる。
 * これは想定内であり、直後に検証フェーズが同じ内容を報告する。
 * ツール自体の異常（設定破損など）も検証フェーズで検出される。
 */
export async function runChecks(
  pi: ExecPort,
  ctx: Workdir,
  targets: readonly string[],
): Promise<CheckRun> {
  return runSpecs(pi, ctx, targets, CHECK_SPECS);
}

/**
 * ターンの変更分を早期に検査する。
 *
 * ターンの途中では自動修正も整形もしない。違反をそのままエージェントに返し、直すかどうかは任せる。
 * suppression は違反の判定ではなくコメントの規約検査のため、最終検査だけが実行する。
 */
export async function runEarlyChecks(
  pi: ExecPort,
  ctx: Workdir,
  targets: readonly string[],
): Promise<CheckRun> {
  return runSpecs(
    pi,
    ctx,
    targets,
    CHECK_SPECS.filter((spec) => spec.early),
  );
}
