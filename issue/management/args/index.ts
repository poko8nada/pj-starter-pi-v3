/**
 * 引数を読み、何をするか決める。
 *
 * 引数がないときも `--help` と同じにする。
 */

import {
  toGroupCode,
  toIssueName,
  type Allocation,
  type GroupCode,
  type IssueName,
} from '../name/index.ts';
import { STATES, type State } from '../store/index.ts';
import type { IssueKind, Priority } from '../types.ts';

/** `--help` が表示する文 */
export const USAGE = `usage: node issue/management/index.ts <command>

  --add [--upgrade] [--continue] <VOO> <title> <high|mid|low> [<title> <high|mid|low> ...]
  --set <state> <YYMMDD_VOO_NN>   move one issue and add the parts the state needs
  --remove <YYMMDD_VOO_NN>        remove one issue
  --list <state>                  list the issues in the state with their kind and title
  --path <YYMMDD_VOO_NN>          print the current file of the issue
  --help                          show this

state: ${STATES.join('  ')}

An issue is one file named <YYMMDD_VOO_NN>.md. Specify its state by name, such as wip.
Use --path <YYMMDD_VOO_NN> to get the file to read or edit.

A move takes one step: not_yet -> wip -> in_review -> done.
pending and archive take an issue from anywhere.
A move to the state it is already in is an error, because it is not a move.

VOO is three uppercase letters: one for the verb, two for the object.
--add accepts one or more title and priority pairs for the same group.
The script names the files using today's date, VOO, and a sequence starting at 01.
A new group is rejected if its YYMMDD_VOO prefix is already used in any state.
With --continue, a used prefix starts at the next number instead.

--add writes each issue's scaffold:
Purpose & Description, Research & Trial, Scope, Definition, Capability Acceptance, and Affected.
Description includes numbered Outcomes and Out of scope.
Definition uses scoped paths such as Development > Capabilities > MIS.create-issue.
Record affected Capabilities even when kept, with the reason.
Capability Acceptance groups cases by Capability ID and test type (Integration, E2E, Unit).
Mark each case Add, Update, Keep or Remove. Give a reason for each removal.
With --upgrade, the same scaffold also includes the upgrade marker and Update Candidates.

--set wip adds parts, right after the title (and marker, when present):
Files, made from the issue's Affected; Todos; and, on a normal issue, Pre-review Confirmation.
A Path in Affected that is still a placeholder is an error, since Files would carry it.

--set in_review adds Review, right after the title (and marker, when present):
One block per type, and two rounds in each.
Use the add/update/drop badges in Files. Select each applicable type once:
  A. Structure: always
  B. Responsibility and C. Dependencies: code or tests
  D. Coding and code comments: code
  E. Test and test comments: tests
  F. Docs: documents
Documents end in .md or .mdx. Tests contain .test., .spec. or .fixture. in the file name.
Other badged paths count as code.
A block's first viewpoint carries two lines, so that a viewpoint can hold more than one finding.
Review ends with Confirmation: verification and findings, plus Owner approval for upgrade issues.

For upgrade issues, --set wip also adds Update Execution, --set in_review adds Audit,
and --set pending adds a place for hold and resume records. Use the same --set command for both kinds.
The upgrade skill checks and records approvals; the CLI does not infer them from the body.

A part that is already there is not added again, and a move never removes one.
`;

/** 作成する issue のタイトルと優先度 */
type IssueDraft = {
  readonly title: string;
  readonly priority: Priority;
};

/** 読み取った命令 */
export type Command =
  | {
      readonly kind: 'add';
      readonly code: GroupCode;
      readonly drafts: readonly IssueDraft[];
      readonly issueKind: IssueKind;
      readonly allocation: Allocation;
    }
  | { readonly kind: 'set'; readonly state: State; readonly name: IssueName }
  | { readonly kind: 'remove'; readonly name: IssueName }
  | { readonly kind: 'list'; readonly state: State }
  | { readonly kind: 'path'; readonly name: IssueName }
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
    return parseAdd(values);
  }
  if (flag === '--set') {
    const [state, name, ...rest] = values;
    if (state === undefined || name === undefined || rest.length > 0) {
      throw new Error(`--set takes 2 value(s): got ${values.length}`);
    }
    return { kind: 'set', state: toState(state), name: toIssueName(name) };
  }
  if (flag === '--remove') {
    const [name, ...rest] = values;
    if (name === undefined || rest.length > 0) {
      throw new Error(`--remove takes 1 value(s): got ${values.length}`);
    }
    return { kind: 'remove', name: toIssueName(name) };
  }
  if (flag === '--list') {
    const [state, ...rest] = values;
    if (state === undefined || rest.length > 0) {
      throw new Error(`--list takes 1 value(s): got ${values.length}`);
    }
    return { kind: 'list', state: toState(state) };
  }
  if (flag === '--path') {
    const [name, ...rest] = values;
    if (name === undefined || rest.length > 0) {
      throw new Error(`--path takes 1 value(s): got ${values.length}`);
    }
    return { kind: 'path', name: toIssueName(name) };
  }
  throw new Error(`unknown argument: ${flag}`);
}

/**
 * 作成のオプション、略号、各 issue のタイトルと優先度を読む。
 * @param values `--add` に続く値
 * @returns 作成の命令
 */
function parseAdd(values: readonly string[]): Extract<Command, { kind: 'add' }> {
  const options = new Set<string>();
  let start = 0;
  while (values[start]?.startsWith('--')) {
    const option = values[start];
    if (option !== '--upgrade' && option !== '--continue') {
      throw new Error(`unknown --add option: ${option}`);
    }
    if (options.has(option)) {
      throw new Error(`duplicate --add option: ${option}`);
    }
    options.add(option);
    start += 1;
  }
  const [code, ...rest] = values.slice(start);
  if (code === undefined || rest.length === 0) {
    throw new Error('--add requires a VOO and one or more title and priority pairs');
  }
  const drafts: IssueDraft[] = [];
  for (const [index, title] of rest.entries()) {
    if (index % 2 !== 0) {
      continue;
    }
    const priority = rest[index + 1];
    if (priority === undefined) {
      throw new Error('--add requires a VOO and one or more title and priority pairs');
    }
    drafts.push({ title: toTitle(title), priority: toPriority(priority) });
  }
  return {
    kind: 'add',
    code: toGroupCode(code),
    drafts,
    issueKind: options.has('--upgrade') ? 'upgrade' : 'normal',
    allocation: options.has('--continue') ? 'continue' : 'new',
  };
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
