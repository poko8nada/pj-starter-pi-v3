/**
 * index — issue の作成と移動、記録の取得・更新・初期化。
 *
 * 使い方は `node issue/management/index.ts --help` で表示する。
 *
 * 保存場所の規則は Module の内側に閉じ、プログラムには保存先のパスを渡さない。
 * プログラムは ID から状態と本文を取得し、取得時の状態と本文との一致を条件に更新する。
 */

import { pathToFileURL } from 'node:url';
import { parse, USAGE, type Command } from './args/index.ts';
import {
  addReview,
  addUpgradeAudit,
  addUpgradeExecution,
  addUpgradePending,
  addWip,
  isUpgradeIssue,
  scaffold,
} from './content/index.ts';
import { assignNames, formatDate, type DateStamp, type IssueName } from './name/index.ts';
import {
  create,
  find,
  list,
  locate,
  move,
  readAt,
  recordsIn,
  remove as removeIssue,
  update,
  type SaveResult,
  type State,
} from './store/index.ts';

// 保存場所の規則は store だけが持つ。
export { addMutationCheck } from './content/index.ts';
export { hasRecords, initializeRecords } from './store/index.ts';
export type { State } from './store/index.ts';
export type { SaveResult } from './store/index.ts';

/** 取得した記録の状態と本文 */
export interface IssueSnapshot {
  readonly state: State;
  readonly body: string;
}

/** ID から記録を取得した結果 */
export type IssueLookup =
  | { readonly kind: 'found'; readonly state: State; readonly body: string }
  | { readonly kind: 'missing' }
  | { readonly kind: 'duplicate' };

/**
 * ID から記録の状態と本文を取得する。
 * @param root プロジェクトのルート
 * @param name issue の名
 * @returns 取得した状態と本文、または見つからない・重複の結果
 */
export function getIssue(root: string, name: IssueName): IssueLookup {
  const place = find(root, name);
  if (place.kind !== 'found') {
    return place;
  }
  return { kind: 'found', state: place.state, body: readAt(place.path) };
}

/**
 * 取得時の状態と本文に一致する場合だけ、本文を保存する。
 * @param root プロジェクトのルート
 * @param name issue の名
 * @param expected 取得時の状態と本文
 * @param body 新しい本文
 * @returns 保存の結果。一致しなければ書き込まない
 */
export function saveIssue(
  root: string,
  name: IssueName,
  expected: IssueSnapshot,
  body: string,
): SaveResult {
  return update(root, name, expected, body);
}

/**
 * 命令を実行する。
 * @param root プロジェクトのルート
 * @param command 読み取った命令
 * @param today 作った日（`YYMMDD`）。既定は今日
 * @returns 表示するテキスト
 */
export function run(
  root: string,
  command: Command,
  today: DateStamp = formatDate(new Date()),
): string {
  let text: string;
  switch (command.kind) {
    case 'help':
      text = USAGE.trimEnd();
      break;
    case 'add':
      text = add(root, command, today);
      break;
    case 'set':
      text = set(root, command.name, command.state);
      break;
    case 'remove':
      text = drop(root, command.name);
      break;
    case 'list':
      text = listState(root, command.state);
      break;
    case 'path':
      text = issuePath(root, command.name);
      break;
  }
  return text;
}

/**
 * 同じ改修の issue をまとめて作る。書き込む前に一式の名を決める。
 * @param root プロジェクトのルート
 * @param command 作成の命令
 * @param today 作った日（`YYMMDD`）
 * @returns 作成したパス。1 行につき 1 件
 */
function add(root: string, command: Extract<Command, { kind: 'add' }>, today: DateStamp): string {
  const { allocation, code, drafts, issueKind } = command;
  const names = assignNames({ date: today, code }, list(root), drafts.length, allocation);
  return drafts
    .map(({ title, priority }, index) => {
      const name = names[index];
      if (name === undefined) {
        throw new Error(`the name for draft ${index} is missing`);
      }
      const path = create(root, name, scaffold(title, priority, issueKind));
      return `created: ${path}`;
    })
    .join('\n');
}

/**
 * 状態を移し、移った先に要る見出しを足す。
 * @param root プロジェクトのルート
 * @param name issue の名
 * @param state 移る先
 * @returns 表示する 1 行
 */
function set(root: string, name: IssueName, state: State): string {
  move(root, name, state, (body) => withHeadings(body, state));
  return `set: ${name} ${state}`;
}

/**
 * issue を消す。
 * @param root プロジェクトのルート
 * @param name issue の名
 * @returns 表示する 1 行
 */
function drop(root: string, name: IssueName): string {
  removeIssue(root, name);
  return `removed: ${name}`;
}

/**
 * 移った先に要る見出しを足す。
 * @param body issue の本文
 * @param state 移る先
 * @returns 見出しを足した本文
 */
function withHeadings(body: string, state: State): string {
  const upgrade = isUpgradeIssue(body);
  if (state === 'wip') {
    const work = addWip(body);
    return upgrade ? addUpgradeExecution(work) : work;
  }
  if (state === 'in_review') {
    const review = addReview(body);
    return upgrade ? addUpgradeAudit(review) : review;
  }
  if (state === 'pending' && upgrade) {
    return addUpgradePending(body);
  }
  return body;
}

/**
 * 指定した状態の記録を、種別とタイトルつきで 1 行ずつ並べる。
 * @param root プロジェクトのルート
 * @param state 状態
 * @returns 1 件につき 1 行。記録がなければ空
 */
function listState(root: string, state: State): string {
  return recordsIn(root, state)
    .map(({ name, body }) => {
      const kind = isUpgradeIssue(body) ? 'upgrade' : 'normal';
      return `${name} ${kind} ${titleOf(body)}`;
    })
    .join('\n');
}

/**
 * 最初の行からタイトルを取り出す。
 * @param body issue の本文
 * @returns `# ` を除いたタイトル。見出しでなければ空
 */
function titleOf(body: string): string {
  const first = body.split('\n', 1)[0] ?? '';
  return first.startsWith('# ') ? first.slice(2) : '';
}

/**
 * ID に対応する現在のパスを返す。
 * @param root プロジェクトのルート
 * @param name issue の名
 * @returns ファイルのパス
 */
function issuePath(root: string, name: IssueName): string {
  const path = locate(root, name);
  if (path === null) {
    throw new Error(`no such issue: ${name}`);
  }
  return path;
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  try {
    console.log(run('.', parse(process.argv.slice(2))));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
