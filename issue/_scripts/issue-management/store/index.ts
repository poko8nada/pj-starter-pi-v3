/**
 * issue の保存場所を扱う。保存場所の規則と、ファイルを移す・消す・書く副作用。
 *
 * 保存場所は 6 つのフォルダで、名がそのまま状態を表す。`issue/` の下に置く。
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
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileName, parseFileName, toIssueName, type IssueName } from '../name/index.ts';

/** issue の保存場所。プロジェクトのルートから見た名前 */
export const ROOT = 'issue';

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
 * 保存場所にある issue のファイル名を集める。
 * @param root issue の保存場所
 * @returns issue のファイル名。フォルダがない場所は飛ばす
 */
export function list(root: string): readonly string[] {
  return STATES.flatMap((state) => filesIn(join(root, DIRECTORIES[state])));
}

/**
 * 1 つのフォルダにある issue のファイル名を集める。
 * @param directory フォルダ
 * @returns issue のファイル名。フォルダがなければ空
 */
function filesIn(directory: string): readonly string[] {
  if (!existsSync(directory)) {
    return [];
  }
  return readdirSync(directory).filter((entry) => parseFileName(entry) !== null);
}

/**
 * issue の場所を探す。
 * @param root issue の保存場所
 * @param name issue の名
 * @returns ファイルのパス。見つからなければ null
 */
export function locate(root: string, name: IssueName): string | null {
  const wanted = toIssueName(name);
  let found: string | null = null;
  for (const state of STATES) {
    const path = join(root, DIRECTORIES[state], fileName(wanted));
    if (!existsSync(path)) {
      continue;
    }
    if (found !== null) {
      throw new Error(`issue is in more than one place: ${wanted}`);
    }
    found = path;
  }
  return found;
}

/**
 * issue を新しく作る（`01not_yet` に置く）。
 * @param root issue の保存場所
 * @param name issue の名
 * @param body 書き込む中身
 * @returns 作ったファイルのパス
 */
export function create(root: string, name: IssueName, body: string): string {
  const wanted = toIssueName(name);
  if (locate(root, wanted) !== null) {
    throw new Error(`issue already exists: ${wanted}`);
  }
  const directory = join(root, DIRECTORIES.not_yet);
  mkdirSync(directory, { recursive: true });
  const path = join(directory, fileName(wanted));
  writeFileSync(path, body, { encoding: 'utf8', flag: 'wx' });
  return path;
}

/**
 * issue の中身を読む。
 * @param root issue の保存場所
 * @param name issue の名
 * @returns 中身
 */
export function read(root: string, name: IssueName): string {
  return readFileSync(pathOf(root, name), 'utf8');
}

/**
 * issue の中身を書き換える。
 * @param root issue の保存場所
 * @param name issue の名
 * @param body 新しい中身
 */
export function write(root: string, name: IssueName, body: string): void {
  writeFileSync(pathOf(root, name), body, 'utf8');
}

/**
 * 状態を移す。移動前に本文を準備できなければ移さない。
 * @param root issue の保存場所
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
  const directory = join(root, DIRECTORIES[to]);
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
 * @param root issue の保存場所
 * @param name issue の名
 */
export function remove(root: string, name: IssueName): void {
  unlinkSync(pathOf(root, name));
}

/**
 * あるはずの issue のパスを返す。
 * @param root issue の保存場所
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
