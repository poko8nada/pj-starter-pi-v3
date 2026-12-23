/**
 * issue の記録の保存場所を扱う。保存場所の規則と、ファイルを移す・消す・書く副作用。
 *
 * 記録は `issue/records/` の下の 6 つのフォルダに置き、フォルダ名が状態を表す。
 * 保存場所のパスは Module の外へは出さない。
 *
 * - `01not_yet` → `10wip` → `20in_review` → `30done` は隣同士だけを移動できる。
 * - `40pending` と `99archive` へは、どの状態からでも移動できる。
 *
 * 判定（`canMove`、`stateOf`）は純粋な関数にして、fs の読み書きはその外に出す。
 */

import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileName, formatName, parseFileName, toIssueName, type IssueName } from '../name/index.ts';

/** 記録専用の領域。プロジェクトのルートから見た名前。Module の外へは出さない */
const RECORDS_ROOT = 'issue/records';

/** 状態。並びは移る順 */
export const STATES = ['not_yet', 'wip', 'in_review', 'done', 'pending', 'archive'] as const;

/** 状態 */
export type State = (typeof STATES)[number];

/** 状態とフォルダ名 */
const DIRECTORIES: Readonly<Record<State, string>> = {
  not_yet: '01not_yet',
  wip: '10wip',
  in_review: '20in_review',
  done: '30done',
  pending: '40pending',
  archive: '99archive',
};

/** 隣同士しか移動できない 4 つの状態。残る `pending` と `archive` へは自由に移動できる */
const CHAIN = ['not_yet', 'wip', 'in_review', 'done'] as const satisfies readonly State[];

/**
 * 状態のフォルダ名を返す。
 * @param state 状態
 * @returns `01not_yet` のようなフォルダ名
 */
export function directoryOf(state: State): string {
  return DIRECTORIES[state];
}

/**
 * フォルダ名を状態に戻す。
 * @param directory フォルダ名
 * @returns 状態。6 つのどれでもなければ null
 */
export function stateOf(directory: string): State | null {
  for (const state of STATES) {
    if (DIRECTORIES[state] === directory) {
      return state;
    }
  }
  return null;
}

/**
 * 移動できるか返す。
 * @param from いまの状態
 * @param to 移る先
 * @returns 移動できるなら true。同じ状態は移ることではないので false
 */
export function canMove(from: State, to: State): boolean {
  if (from === to) {
    return false;
  }
  const index = CHAIN.findIndex((state) => state === from);
  const target = CHAIN.findIndex((state) => state === to);
  if (index === -1 || target === -1) {
    return true;
  }
  return Math.abs(index - target) === 1;
}

/**
 * 記録の置き場所を返す。
 * @param root プロジェクトのルート
 * @returns `issue/records` の絶対パス、またはルートからのパス
 */
function recordsRoot(root: string): string {
  return join(root, RECORDS_ROOT);
}

/**
 * 状態のフォルダを返す。
 * @param root プロジェクトのルート
 * @param state 状態
 * @returns 状態のフォルダ
 */
function stateFolder(root: string, state: State): string {
  return join(recordsRoot(root), DIRECTORIES[state]);
}

/**
 * 保存場所にある issue のファイル名を集める。
 * @param root プロジェクトのルート
 * @returns issue のファイル名。フォルダがない場所は飛ばす
 */
export function list(root: string): readonly string[] {
  return STATES.flatMap((state) => filesIn(root, state));
}

/**
 * 1 つの状態のフォルダにある issue のファイル名を集める。
 * @param root プロジェクトのルート
 * @param state 状態
 * @returns issue のファイル名。フォルダがなければ空
 */
export function filesIn(root: string, state: State): readonly string[] {
  const directory = stateFolder(root, state);
  if (!existsSync(directory)) {
    return [];
  }
  return readdirSync(directory).filter((entry) => parseFileName(entry) !== null);
}

/** 一覧に出す 1 件の記録 */
export interface RecordEntry {
  readonly name: IssueName;
  readonly body: string;
}

/**
 * 指定した状態の記録を名前順で読む。
 * @param root プロジェクトのルート
 * @param state 状態
 * @returns 記録の名前と本文。フォルダがなければ空
 */
export function recordsIn(root: string, state: State): readonly RecordEntry[] {
  const directory = stateFolder(root, state);
  if (!existsSync(directory)) {
    return [];
  }
  return readdirSync(directory)
    .flatMap((entry): readonly RecordEntry[] => {
      const parsed = parseFileName(entry);
      if (parsed === null) {
        return [];
      }
      return [
        {
          name: formatName(parsed.date, parsed.code, parsed.sequence),
          body: readFileSync(join(directory, entry), 'utf8'),
        },
      ];
    })
    .toSorted((a, b) => a.name.localeCompare(b.name));
}

/** 記録の場所 */
export type Place =
  | { readonly kind: 'found'; readonly path: string; readonly state: State }
  | { readonly kind: 'missing' }
  | { readonly kind: 'duplicate' };

/**
 * issue の場所を探す。重複はどちらも選ばない。
 * @param root プロジェクトのルート
 * @param name issue の名
 * @returns 見つけた場所、見つからない、または重複
 */
export function find(root: string, name: IssueName): Place {
  const wanted = toIssueName(name);
  let found: { readonly path: string; readonly state: State } | null = null;
  for (const state of STATES) {
    const path = join(stateFolder(root, state), fileName(wanted));
    if (!existsSync(path)) {
      continue;
    }
    if (found !== null) {
      return { kind: 'duplicate' };
    }
    found = { path, state };
  }
  return found === null ? { kind: 'missing' } : { kind: 'found', ...found };
}

/**
 * issue の場所を探す。重複は拒否する。
 * @param root プロジェクトのルート
 * @param name issue の名
 * @returns ファイルのパス。見つからなければ null
 */
export function locate(root: string, name: IssueName): string | null {
  const place = find(root, name);
  if (place.kind === 'duplicate') {
    throw new Error(`issue is in more than one place: ${name}`);
  }
  return place.kind === 'found' ? place.path : null;
}

/**
 * 見つけた場所の本文を読む。
 * @param path ファイルのパス
 * @returns 中身
 */
export function readAt(path: string): string {
  return readFileSync(path, 'utf8');
}

/**
 * issue を新しく作る（`01not_yet` に置く）。
 * @param root プロジェクトのルート
 * @param name issue の名
 * @param body 書き込む中身
 * @returns 作ったファイルのパス
 */
export function create(root: string, name: IssueName, body: string): string {
  const wanted = toIssueName(name);
  if (locate(root, wanted) !== null) {
    throw new Error(`issue already exists: ${wanted}`);
  }
  const directory = stateFolder(root, 'not_yet');
  mkdirSync(directory, { recursive: true });
  const path = join(directory, fileName(wanted));
  writeFileSync(path, body, { encoding: 'utf8', flag: 'wx' });
  return path;
}

/**
 * issue の中身を読む。
 * @param root プロジェクトのルート
 * @param name issue の名
 * @returns 中身
 */
export function read(root: string, name: IssueName): string {
  return readFileSync(pathOf(root, name), 'utf8');
}

/**
 * issue の中身を書き換える。
 * @param root プロジェクトのルート
 * @param name issue の名
 * @param body 新しい中身
 */
export function write(root: string, name: IssueName, body: string): void {
  writeFileSync(pathOf(root, name), body, 'utf8');
}

/** 取得した記録の状態と本文 */
export interface Snapshot {
  readonly state: State;
  readonly body: string;
}

/** 取得時の状態と本文を照合して保存した結果 */
export type SaveResult =
  | { readonly kind: 'saved' }
  | { readonly kind: 'missing' }
  | { readonly kind: 'duplicate' }
  | { readonly kind: 'conflict' }
  | { readonly kind: 'failed'; readonly reason: string };

/**
 * 取得後に記録を引き直し、状態と本文の両方が取得時の値と一致する場合だけ保存する。
 * 一致しなければ書き込まず、削除された記録を再作成しない。
 * @param root プロジェクトのルート
 * @param name issue の名
 * @param expected 取得時の状態と本文
 * @param nextBody 新しい本文
 * @returns 保存の結果
 */
export function update(
  root: string,
  name: IssueName,
  expected: Snapshot,
  nextBody: string,
): SaveResult {
  const place = find(root, name);
  if (place.kind === 'missing') {
    return { kind: 'missing' };
  }
  if (place.kind === 'duplicate') {
    return { kind: 'duplicate' };
  }
  let current: string;
  try {
    current = readFileSync(place.path, 'utf8');
  } catch (error) {
    return { kind: 'failed', reason: error instanceof Error ? error.message : String(error) };
  }
  if (place.state !== expected.state || current !== expected.body) {
    return { kind: 'conflict' };
  }
  try {
    writeFileSync(place.path, nextBody, 'utf8');
  } catch (error) {
    return { kind: 'failed', reason: error instanceof Error ? error.message : String(error) };
  }
  return { kind: 'saved' };
}

/**
 * 状態を移す。移動前に本文を準備できなければ移さない。
 * @param root プロジェクトのルート
 * @param name issue の名
 * @param to 移る先
 * @param prepareBody 移動前に新しい本文を作る処理
 */
export function move(
  root: string,
  name: IssueName,
  to: State,
  prepareBody: (body: string) => string,
): void {
  const from = pathOf(root, name);
  const state = stateOf(basename(dirname(from)));
  if (state === null) {
    throw new Error(`unknown place for ${name}: ${dirname(from)}`);
  }
  if (!canMove(state, to)) {
    throw new Error(`cannot move ${state} to ${to}: ${name}`);
  }
  const body = readFileSync(from, 'utf8');
  const next = prepareBody(body);
  const directory = stateFolder(root, to);
  mkdirSync(directory, { recursive: true });
  const path = join(directory, fileName(name));
  if (existsSync(path)) {
    throw new Error(`already there: ${path}`);
  }
  renameSync(from, path);
  if (next !== body) {
    writeFileSync(path, next, 'utf8');
  }
}

/**
 * issue を消す。
 * @param root プロジェクトのルート
 * @param name issue の名
 */
export function remove(root: string, name: IssueName): void {
  unlinkSync(pathOf(root, name));
}

/**
 * あるはずの issue のパスを返す。
 * @param root プロジェクトのルート
 * @param name issue の名
 * @returns ファイルのパス
 */
function pathOf(root: string, name: IssueName): string {
  const path = locate(root, name);
  if (path === null) {
    throw new Error(`no such issue: ${name}`);
  }
  return path;
}

/**
 * 記録専用領域があるか返す。空のフォルダでも存在すれば true で、パスや件数は返さない。
 * @param root プロジェクトのルート
 * @returns 存在すれば true
 */
export function hasRecords(root: string): boolean {
  return existsSync(recordsRoot(root));
}

/**
 * 記録専用領域全体を削除する。存在しなければ何もしない。
 * @param root プロジェクトのルート
 */
export function initializeRecords(root: string): void {
  rmSync(recordsRoot(root), { recursive: true, force: true });
}
