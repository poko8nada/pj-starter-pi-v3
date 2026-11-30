/**
 * 引数を読み、何をするか決める。
 *
 *   issue-management --add <title> <high|mid|low>
 *   issue-management --set <state> <YYMMDD_NN>
 *   issue-management --remove <YYMMDD_NN>
 *   issue-management --help
 *
 * 引数がないときも `--help` と同じにする。
 */

import type { Priority } from '../content/index.ts';
import { toIssueName, type IssueName } from '../name/index.ts';
import { STATES, type State } from '../store/index.ts';

/** `--help` が表示する文 */
export const USAGE = `usage: issue-management <command>

  --add <title> <high|mid|low>   create an issue in 01not_yet
  --set <state> <YYMMDD_NN>      move an issue, and add the headings the state needs
  --remove <YYMMDD_NN>           remove an issue
  --help                         show this

state: ${STATES.join(' | ')}
`;

/** 読み取った命令 */
export type Command =
  | { readonly kind: 'add'; readonly title: string; readonly priority: Priority }
  | { readonly kind: 'set'; readonly state: State; readonly name: IssueName }
  | { readonly kind: 'remove'; readonly name: IssueName }
  | { readonly kind: 'help' };

/**
 * 引数を読む。
 * @param argv `--` より後ろの引数
 * @returns 命令
 */
export function parse(argv: readonly string[]): Command {
  if (argv.length === 0) {
    return { kind: 'help' };
  }
  const flag = argv[0];
  const values = argv.slice(1);
  if (flag === '--help') {
    expectValues(flag, values, 0);
    return { kind: 'help' };
  }
  if (flag === '--add') {
    expectValues(flag, values, 2);
    return { kind: 'add', title: toTitle(values[0]), priority: toPriority(values[1]) };
  }
  if (flag === '--set') {
    expectValues(flag, values, 2);
    return { kind: 'set', state: toState(values[0]), name: toIssueName(values[1]) };
  }
  if (flag === '--remove') {
    expectValues(flag, values, 1);
    return { kind: 'remove', name: toIssueName(values[0]) };
  }
  throw new Error(`unknown argument: ${flag}`);
}

/**
 * 値の数を確かめる。
 * @param flag 命令の名前
 * @param values 続く値
 * @param count 要る数
 */
function expectValues(flag: string, values: readonly string[], count: number): void {
  if (values.length !== count) {
    throw new Error(`${flag} takes ${count} value(s): got ${values.length}`);
  }
}

/**
 * タイトルを確かめる（1 行目に置くので、改行を含めさせない）。
 * @param value 確かめる値
 * @returns タイトル
 */
function toTitle(value: string): string {
  const title = value.trim();
  if (title === '') {
    throw new Error('empty title');
  }
  if (title.includes('\n')) {
    throw new Error('title must be one line');
  }
  return title;
}

/**
 * 優先度を確かめる。
 * @param value 確かめる値
 * @returns 優先度
 */
function toPriority(value: string): Priority {
  if (value !== 'high' && value !== 'mid' && value !== 'low') {
    throw new Error(`not a priority: ${value}`);
  }
  return value;
}

/**
 * 状態を確かめる。
 * @param value 確かめる値
 * @returns 状態
 */
function toState(value: string): State {
  const found = STATES.find((state) => state === value);
  if (found === undefined) {
    throw new Error(`not a state: ${value}`);
  }
  return found;
}
