// コミットと親の解決、履歴、未コミット変更、差分ファイルと変更後の行範囲を担う。
// Git の引数と出力の解釈をここに閉じ、利用側には目的別の結果だけを返す。
import { failureReason, runGitSync } from '../exec/index.ts';

/** 変更後の行の範囲である。 */
export interface ChangedLines {
  readonly first: number;
  readonly last: number;
}

/** コミットの解決結果である。 */
export type CommitResult =
  | { readonly kind: 'resolved'; readonly commit: string }
  | { readonly kind: 'failed'; readonly reason: string };

/** 履歴の取得結果である。 */
export type CommitsResult =
  | { readonly kind: 'listed'; readonly commits: readonly string[] }
  | { readonly kind: 'failed'; readonly reason: string };

/** 未コミット変更の取得結果である。 */
export type WorkingChangesResult =
  | { readonly kind: 'listed'; readonly files: readonly string[] }
  | { readonly kind: 'failed'; readonly reason: string };

/** 差分ファイルの取得結果である。 */
export type DiffFilesResult =
  | { readonly kind: 'listed'; readonly files: readonly string[] }
  | { readonly kind: 'failed'; readonly reason: string };

/** 変更後の行範囲の取得結果である。 */
export type ChangedLinesResult =
  | { readonly kind: 'ready'; readonly lines: readonly ChangedLines[] }
  | { readonly kind: 'failed'; readonly reason: string };

/** コンテキストなしの Git 差分から、変更後の行だけを取り出す。 */
export function changedLines(patch: string): readonly ChangedLines[] {
  const ranges: ChangedLines[] = [];
  for (const match of patch.matchAll(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/gm)) {
    const first = Number(match[1]);
    const count = Number(match[2] ?? 1);
    if (count > 0) {
      ranges.push({ first, last: first + count - 1 });
    }
  }
  return ranges;
}

/** リビジョンをコミットに解決する内部処理である。 */
function resolveRevision(
  repo: string,
  revision: string,
  env: Readonly<NodeJS.ProcessEnv>,
): CommitResult {
  const result = runGitSync(repo, ['rev-parse', '--verify', revision], env);
  if (result.kind === 'failed') {
    return { kind: 'failed', reason: result.reason };
  }
  if (result.status !== 0) {
    return { kind: 'failed', reason: failureReason(result) };
  }
  const commit = result.stdout.trim();
  if (commit === '') {
    throw new Error(`resolve commit failed: ${revision}`);
  }
  return { kind: 'resolved', commit };
}

/** 指定したコミットの親を解決する。 */
export function parentCommit(
  repo: string,
  commit: string,
  env: Readonly<NodeJS.ProcessEnv>,
): CommitResult {
  return resolveRevision(repo, `${commit}^`, env);
}

/** 指定した参照をコミットに解決する。 */
export function resolveCommit(
  repo: string,
  ref: string,
  env: Readonly<NodeJS.ProcessEnv>,
): CommitResult {
  return resolveRevision(repo, `${ref}^{commit}`, env);
}

/** 指定したコミットから HEAD までの履歴を返す。 */
export function commitsSince(
  repo: string,
  since: string,
  env: Readonly<NodeJS.ProcessEnv>,
): CommitsResult {
  const result = runGitSync(repo, ['log', '--format=%H', `${since}..HEAD`], env);
  if (result.kind === 'failed') {
    return { kind: 'failed', reason: result.reason };
  }
  if (result.status !== 0) {
    return { kind: 'failed', reason: failureReason(result) };
  }
  return {
    kind: 'listed',
    commits: result.stdout.split('\n').filter((line) => line !== ''),
  };
}

/** `status --porcelain -z` の出力からパスを取り出す。形式が想定と違えば投げる。 */
function parseStatusPaths(output: string): readonly string[] {
  const files: string[] = [];
  for (const entry of output.split('\0')) {
    if (entry === '') {
      continue;
    }
    if (entry.length < 4) {
      throw new Error(`unexpected status entry: ${entry}`);
    }
    files.push(entry.slice(3));
  }
  return files;
}

/** 未コミットの変更パスを返す。名前の変更は削除と追加に分ける。 */
export function workingChanges(
  repo: string,
  env: Readonly<NodeJS.ProcessEnv>,
): WorkingChangesResult {
  const result = runGitSync(
    repo,
    ['status', '--porcelain', '-z', '--no-renames', '--untracked-files=all'],
    env,
  );
  if (result.kind === 'failed') {
    return { kind: 'failed', reason: result.reason };
  }
  if (result.status !== 0) {
    return { kind: 'failed', reason: failureReason(result) };
  }
  return { kind: 'listed', files: parseStatusPaths(result.stdout) };
}

/** 2 コミット間の差分ファイルを返す。名前の変更は削除と追加に分ける。 */
export function diffFiles(
  repo: string,
  since: string,
  env: Readonly<NodeJS.ProcessEnv>,
): DiffFilesResult {
  const result = runGitSync(
    repo,
    ['diff', '--name-only', '-z', '--no-renames', `${since}..HEAD`],
    env,
  );
  if (result.kind === 'failed') {
    return { kind: 'failed', reason: result.reason };
  }
  if (result.status !== 0) {
    return { kind: 'failed', reason: failureReason(result) };
  }
  return {
    kind: 'listed',
    files: result.stdout.split('\0').filter((file) => file !== ''),
  };
}

/** 指定したファイルの変更後の行範囲を返す。削除だけの差分には行を作らない。 */
export function diffChangedLines(
  repo: string,
  since: string,
  file: string,
  env: Readonly<NodeJS.ProcessEnv>,
): ChangedLinesResult {
  const result = runGitSync(
    repo,
    [
      'diff',
      '--no-color',
      '--no-ext-diff',
      '--no-textconv',
      '--no-renames',
      '-U0',
      `${since}..HEAD`,
      '--',
      `:(literal)${file}`,
    ],
    env,
  );
  if (result.kind === 'failed') {
    return { kind: 'failed', reason: result.reason };
  }
  if (result.status !== 0) {
    return { kind: 'failed', reason: failureReason(result) };
  }
  return { kind: 'ready', lines: changedLines(result.stdout) };
}
