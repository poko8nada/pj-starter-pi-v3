/**
 * 引数を読み、何をするか決める。
 *
 *   issue-management --add <title> <high|mid|low> [--upgrade]
 *   issue-management --set <state> <YYMMDD_NN>
 *   issue-management --remove <YYMMDD_NN>
 *   issue-management --help
 *
 * 引数がないときも `--help` と同じにする。
 */

import type { IssueKind, Priority } from '../content/index.ts';
import { toIssueName, type IssueName } from '../name/index.ts';
import { directoryOf, STATES, type State } from '../store/index.ts';

/** `--help` が表示する文 */
export const USAGE = `usage: issue-management <command>

  --add <title> <high|mid|low> [--upgrade]   make an issue
  --set <state> <YYMMDD_NN>                 move an issue, and add the parts the state needs
  --remove <YYMMDD_NN>                      remove an issue
  --help                                   show this

state: ${STATES.map((state) => `${state}(${directoryOf(state)})`).join('  ')}

An issue is one file, issue/<state>/<YYMMDD_NN>.md. The state is the folder the file sits in.

A move takes one step: not_yet -> wip -> in_review -> done.
pending and archive take an issue from anywhere.
A move to the state it is already in is an error, because it is not a move.

The script names the file, from the day it is made and the issues made that day.
You do not choose the name, and you do not make a folder.

--add writes the issue's scaffold:
Purpose & Description, Research & Trial, Scope, Feature Acceptance, Definition, and Affected.
With --upgrade, it writes an upgrade issue instead: a kind marker, Target & Decisions, and Changes & Verification.

For standard issues, --set wip adds two parts, right after the title:
Files, made from the issue's Affected, and Todos.
A Path in Affected that is still a placeholder is an error, since Files would carry it.

--set in_review adds Review, right after the title:
One block per type, and two rounds in each.
The types come from the badges in Files: A always, and B, C or D when a changed path is code, a test or a doc.
A block's first viewpoint carries two lines, so that a viewpoint can hold more than one finding.
The Review ends with the Confirmation: the verification and the findings.

For upgrade issues, --set wip adds no headings and --set in_review adds Review & Audit.
Use the same --set command for both kinds.

A part that is already there is not added again, and a move never removes one.
`;

/** 読み取った命令 */
export type Command =
  | {
      readonly kind: 'add';
      readonly title: string;
      readonly priority: Priority;
      readonly issueKind: IssueKind;
    }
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
    const upgrade = values[2] === '--upgrade';
    expectValues(flag, values, upgrade ? 3 : 2);
    return {
      kind: 'add',
      title: toTitle(values[0]),
      priority: toPriority(values[1]),
      issueKind: upgrade ? 'upgrade' : 'standard',
    };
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
