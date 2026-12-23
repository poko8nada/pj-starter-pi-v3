// リポジトリのルート取得と、実 Git を使う結合テストの準備・状態取得のための操作である。
// 初期化・設定・ステージ・コミットと、作業ディレクトリの状態の取得を目的別に提供する。
import { readFileSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { failureReason, gitOutput, runGitSync } from '../exec/index.ts';
import { workingChanges } from '../history/index.ts';

/** コミットに付ける作成者の名前とメールである。 */
export interface Identity {
  readonly name: string;
  readonly email: string;
}

/** `ls-files --stage` が返すインデックスの 1 項目である。 */
export interface IndexEntry {
  readonly mode: string;
  readonly hash: string;
  readonly stage: number;
  readonly path: string;
}

/** リポジトリのルート取得の結果である。 */
export type TopLevelResult =
  | { readonly kind: 'found'; readonly path: string }
  | { readonly kind: 'unknown'; readonly reason: string };

/** リポジトリの状態を表す値である。 */
export interface RepositoryState {
  readonly head: string;
  readonly branch: string | null;
  readonly indexEntries: readonly IndexEntry[];
  readonly changes: readonly string[];
  readonly config: string;
}

/** 報告されたパスを cwd 基準の絶対パスに直す。 */
function absoluteFrom(cwd: string, raw: string): string {
  const trimmed = raw.trim();
  return isAbsolute(trimmed) ? trimmed : resolve(cwd, trimmed);
}

/** インデックスの 1 行を解析する。形式が想定と違えば投げる。 */
function parseIndexEntry(entry: string): IndexEntry {
  const tab = entry.indexOf('\t');
  if (tab === -1) {
    throw new Error(`unexpected index entry: ${entry}`);
  }
  const fields = entry.slice(0, tab).split(' ');
  const [mode, hash, stageText] = fields;
  if (fields.length !== 3 || mode === undefined || hash === undefined || stageText === undefined) {
    throw new Error(`unexpected index entry: ${entry}`);
  }
  const stage = Number(stageText);
  if (!Number.isInteger(stage)) {
    throw new Error(`unexpected index entry: ${entry}`);
  }
  return { mode, hash, stage, path: entry.slice(tab + 1) };
}

/** 作業ディレクトリが入るリポジトリのルートを返す。Git の管理外なら unknown を返す。 */
export function topLevel(cwd: string, env: Readonly<NodeJS.ProcessEnv>): TopLevelResult {
  const result = runGitSync(cwd, ['rev-parse', '--show-toplevel'], env);
  if (result.kind === 'failed') {
    return { kind: 'unknown', reason: result.reason };
  }
  if (result.status !== 0) {
    return { kind: 'unknown', reason: failureReason(result) };
  }
  const path = result.stdout.trim();
  if (path === '') {
    throw new Error('resolve repository root failed: empty');
  }
  return { kind: 'found', path };
}

/** リポジトリを初期化する。 */
export function initRepo(cwd: string, env: Readonly<NodeJS.ProcessEnv>): void {
  gitOutput(cwd, ['init', '-q'], env, 'init repository');
}

/** コミットの作成者を設定する。 */
export function configureIdentity(
  cwd: string,
  identity: Identity,
  env: Readonly<NodeJS.ProcessEnv>,
): void {
  gitOutput(cwd, ['config', 'user.name', identity.name], env, 'set user name');
  gitOutput(cwd, ['config', 'user.email', identity.email], env, 'set user email');
}

/** 指定したパスをステージする。 */
export function stagePaths(
  cwd: string,
  paths: readonly string[],
  env: Readonly<NodeJS.ProcessEnv>,
): void {
  if (paths.length === 0) {
    return;
  }
  gitOutput(cwd, ['add', '--', ...paths], env, 'stage paths');
}

/** 作業ツリーの変更をすべてステージする。 */
export function stageAll(cwd: string, env: Readonly<NodeJS.ProcessEnv>): void {
  gitOutput(cwd, ['add', '-A'], env, 'stage all');
}

/** ステージ済みの変更をコミットする。 */
export function commit(cwd: string, message: string, env: Readonly<NodeJS.ProcessEnv>): void {
  gitOutput(cwd, ['commit', '-q', '-m', message], env, 'commit');
}

/** 現在の HEAD のコミットを返す。 */
export function headCommit(cwd: string, env: Readonly<NodeJS.ProcessEnv>): string {
  return gitOutput(cwd, ['rev-parse', '--verify', 'HEAD'], env, 'resolve HEAD').trim();
}

/** Git 管理領域の絶対パスを返す。 */
export function gitDir(cwd: string, env: Readonly<NodeJS.ProcessEnv>): string {
  return absoluteFrom(cwd, gitOutput(cwd, ['rev-parse', '--git-dir'], env, 'resolve git dir'));
}

/** 共有の設定がある Git 管理領域の絶対パスを返す。 */
function commonDir(cwd: string, env: Readonly<NodeJS.ProcessEnv>): string {
  return absoluteFrom(
    cwd,
    gitOutput(cwd, ['rev-parse', '--git-common-dir'], env, 'resolve git common dir'),
  );
}

/** 現在のブランチ名を返す。HEAD がブランチから切り離されていれば null を返す。 */
function branchOf(cwd: string, env: Readonly<NodeJS.ProcessEnv>): string | null {
  const result = runGitSync(cwd, ['symbolic-ref', '--short', '-q', 'HEAD'], env);
  if (result.kind === 'failed') {
    throw new Error(`resolve HEAD branch failed: ${result.reason}`);
  }
  if (result.status === 0) {
    return result.stdout.trim();
  }
  if (result.status === 1) {
    return null;
  }
  throw new Error(`resolve HEAD branch failed: ${failureReason(result)}`);
}

/** インデックスの項目を返す。 */
function indexEntriesOf(cwd: string, env: Readonly<NodeJS.ProcessEnv>): readonly IndexEntry[] {
  const raw = gitOutput(cwd, ['ls-files', '--stage', '-z'], env, 'list index');
  return raw
    .split('\0')
    .filter((entry) => entry !== '')
    .map(parseIndexEntry);
}

/** 未コミットの変更パスを返す。 */
function changesOf(cwd: string, env: Readonly<NodeJS.ProcessEnv>): readonly string[] {
  const result = workingChanges(cwd, env);
  if (result.kind === 'failed') {
    throw new Error(`read working tree state failed: ${result.reason}`);
  }
  return result.files;
}

/** 共有設定ファイルの内容を返す。 */
function configOf(cwd: string, env: Readonly<NodeJS.ProcessEnv>): string {
  return readFileSync(join(commonDir(cwd, env), 'config'), 'utf8');
}

/** 指定した設定キーの値を返す。 */
export function configValue(cwd: string, key: string, env: Readonly<NodeJS.ProcessEnv>): string {
  return gitOutput(cwd, ['config', '--get', key], env, `read config ${key}`).trim();
}

/** HEAD にある指定ファイルの内容を返す。 */
export function fileAtHead(cwd: string, path: string, env: Readonly<NodeJS.ProcessEnv>): string {
  return gitOutput(cwd, ['show', `HEAD:${path}`], env, `read ${path} at HEAD`);
}

/** 指定したリポジトリの HEAD・ブランチ・インデックス・変更・設定をまとめて返す。 */
export function repositoryState(cwd: string, env: Readonly<NodeJS.ProcessEnv>): RepositoryState {
  return {
    head: headCommit(cwd, env),
    branch: branchOf(cwd, env),
    indexEntries: indexEntriesOf(cwd, env),
    changes: changesOf(cwd, env),
    config: configOf(cwd, env),
  };
}
