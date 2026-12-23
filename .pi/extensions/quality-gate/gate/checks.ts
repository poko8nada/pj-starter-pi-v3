import { existsSync } from 'node:fs';
import { relative } from 'node:path';
import { runFormat } from '../../../../tooling/checks/format/index.ts';
import type { Exec as LintExec } from '../../../../tooling/checks/lint/index.ts';
import { runLint } from '../../../../tooling/checks/lint/index.ts';
import { runGitCheck } from '../../../../tooling/checks/git-check/index.ts';
import { runSuppressionCheck } from '../../../../tooling/checks/suppression-check/index.ts';
import { runTypecheck } from '../../../../tooling/checks/typecheck/index.ts';
import type { CheckOutcome, CheckRun, CheckStatus } from './report.ts';
import type { GateGit } from './targets.ts';

/** 自動修正フェーズと検証フェーズのどちらである。 */
type Phase = 'fix' | 'verify';

/** 検査 Module が返す結果である。 */
type ModuleResult =
  | { readonly kind: 'skipped' }
  | { readonly kind: CheckStatus; readonly output: string };

/** 1 つのチェック定義である。配列順に実行する。 */
interface CheckSpec {
  readonly phase: Phase;
  readonly label: string;
  /** 早期検査でも実行するかどうかである。早期検査は検証フェーズの検査だけを持つ。 */
  readonly early: boolean;
  readonly run: (pi: ExecPort, cwd: string, files: readonly string[]) => Promise<ModuleResult>;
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
    early: false,
    run: (pi, cwd, files) => runLint(cwd, files, { fix: true }, pi.exec),
  },
  {
    phase: 'fix',
    label: 'format',
    early: false,
    run: (pi, cwd, files) => runFormat(cwd, files, { check: false }, pi.exec),
  },
  {
    phase: 'verify',
    label: 'lint',
    early: true,
    run: (pi, cwd, files) => runLint(cwd, files, { fix: false }, pi.exec),
  },
  {
    phase: 'verify',
    label: 'suppression',
    early: false,
    run: (_pi, cwd, files) => Promise.resolve(runSuppressionCheck(cwd, files, { report: false })),
  },
  {
    phase: 'verify',
    label: 'git-check',
    early: false,
    run: (_pi, cwd, files) => Promise.resolve(runGitCheck(cwd, files)),
  },
  {
    phase: 'verify',
    label: 'typecheck',
    early: true,
    run: (pi, cwd, files) => runTypecheck(cwd, files, pi.exec),
  },
];

export function toRelative(cwd: string, path: string): string {
  const rel = relative(cwd, path);
  return rel === '' ? path : rel;
}

/** コマンドを実行する窓口である。検査 Module の `exec` と Git の公開操作 `git` を、決まった形で受ける。 */
export interface ExecPort {
  readonly exec: LintExec;
  readonly git: GateGit;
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

  const result = await pi.git.ignoredPaths(cwd, existing);
  if (result.kind === 'failed') {
    // 判定できなかったファイルは検査対象に残す
    return { checked: existing, skipped: deleted };
  }

  const ignored = new Set(result.ignored);
  return {
    checked: existing.filter((path) => !ignored.has(path)),
    skipped: [...deleted, ...existing.filter((path) => ignored.has(path))],
  };
}

/** 検査 Module の結果を CheckOutcome に変換する。省略なら undefined を返す。 */
function toOutcome(label: string, result: ModuleResult): CheckOutcome | undefined {
  if (result.kind === 'skipped') {
    return undefined;
  }
  return { label, status: result.kind, output: result.output };
}

/** 1 つのチェックを実行する。対象がない場合は undefined を返す。 */
async function runCheck(
  pi: ExecPort,
  cwd: string,
  spec: CheckSpec,
  checked: readonly string[],
): Promise<CheckOutcome | undefined> {
  const result = await spec.run(pi, cwd, checked);
  return toOutcome(spec.label, result);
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
