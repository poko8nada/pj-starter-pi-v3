/**
 * index — issue の作成と移動。
 *
 *   node index.ts --add <title> <high|mid|low>
 *   node index.ts --set <state> <YYMMDD_NN>
 *   node index.ts --remove <YYMMDD_NN>
 *   node index.ts --help
 *
 * `--set wip` は Files と Todos を、`--set in_review` は Review を足す。
 * 足すのは移す前で、移せない相手なら本文も動かない。
 */

import { pathToFileURL } from 'node:url';
import { parse, USAGE, type Command } from './args/index.ts';
import { addReview, addWip, scaffold, type Priority } from './content/index.ts';
import { assignNames, formatDate, type DateStamp, type IssueName } from './name/index.ts';
import {
  create,
  list,
  move,
  read,
  remove as removeIssue,
  ROOT,
  write,
  type State,
} from './store/index.ts';

/**
 * 命令を実行する。
 * @param root issue の保存場所
 * @param command 読み取った命令
 * @param today 作った日（`YYMMDD`）。既定は今日
 * @returns 表示する 1 行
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
      return add(root, command.title, command.priority, today);
    case 'set':
      return set(root, command.name, command.state);
    case 'remove':
      return drop(root, command.name);
  }
  const exhaustive: never = command;
  return exhaustive;
}

/**
 * issue を 1 つ作る。
 * @param root issue の保存場所
 * @param title タイトル
 * @param priority 優先度
 * @param today 作った日（`YYMMDD`）
 * @returns 表示する 1 行
 */
function add(root: string, title: string, priority: Priority, today: DateStamp): string {
  const [name] = assignNames(today, list(root), 1);
  const path = create(root, name, scaffold(title, priority));
  return `created: ${path}`;
}

/**
 * 状態を移し、移った先に要る見出しを足す。
 * @param root issue の保存場所
 * @param name issue の名
 * @param state 移る先
 * @returns 表示する 1 行
 */
function set(root: string, name: IssueName, state: State): string {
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
  if (state === 'wip') {
    return addWip(body);
  }
  if (state === 'in_review') {
    return addReview(body);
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
