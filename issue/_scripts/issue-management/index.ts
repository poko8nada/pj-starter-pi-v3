/**
 * index — issue の作成と移動。
 *
 * 使い方は `node index.ts --help` で表示する。
 *
 * 移動先と issue の種別に応じて見出しを追加する。
 * 追加する本文は移動前に作り、移動できない場合は書き込まない。
 */

import { basename, dirname } from 'node:path';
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
  canMove,
  create,
  list,
  locate,
  move,
  read,
  remove as removeIssue,
  ROOT,
  stateOf,
  write,
  type State,
} from './store/index.ts';

/**
 * 命令を実行する。
 * @param root issue の保存場所
 * @param command 読み取った命令
 * @param today 作った日（`YYMMDD`）。既定は今日
 * @returns 表示するテキスト
 */
export function run(
  root: string,
  command: Command,
  today: DateStamp = formatDate(new Date()),
): string {
  switch (command.kind) {
    case 'help':
      return USAGE.trimEnd();
    case 'add':
      return add(root, command, today);
    case 'set':
      return set(root, command.name, command.state);
    case 'remove':
      return drop(root, command.name);
  }
  const exhaustive: never = command;
  return exhaustive;
}

/**
 * 同じ改修の issue をまとめて作る。書き込む前に一式の名を決める。
 * @param root issue の保存場所
 * @param command 作成の命令
 * @param today 作った日（`YYMMDD`）
 * @returns 作成したパス。1 行につき 1 件
 */
function add(root: string, command: Extract<Command, { kind: 'add' }>, today: DateStamp): string {
  const { allocation, code, drafts, issueKind } = command;
  const names = assignNames({ date: today, code }, list(root), drafts.length, allocation);
  return drafts
    .map(({ title, priority }, index) => {
      const path = create(root, names[index], scaffold(title, priority, issueKind));
      return `created: ${path}`;
    })
    .join('\n');
}

/**
 * 状態を移し、移った先に要る見出しを足す。
 * @param root issue の保存場所
 * @param name issue の名
 * @param state 移る先
 * @returns 表示する 1 行
 */
function set(root: string, name: IssueName, state: State): string {
  const path = locate(root, name);
  if (path === null) {
    throw new Error(`no such issue: ${name}`);
  }
  const from = stateOf(basename(dirname(path)));
  if (from === null || !canMove(from, state)) {
    throw new Error(`cannot move ${from} to ${state}: ${name}`);
  }
  const body = read(root, name);
  const next = withHeadings(body, state);
  move(root, name, state);
  if (next !== body) {
    write(root, name, next);
  }
  return `set: ${name} ${state}`;
}

/**
 * issue を消す。
 * @param root issue の保存場所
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

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  try {
    console.log(run(ROOT, parse(process.argv.slice(2))));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
