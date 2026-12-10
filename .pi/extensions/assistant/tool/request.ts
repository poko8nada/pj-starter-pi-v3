/**
 * `assistant` の入力を、実行できるタスクに直す。
 *
 * 1 件でも複数件でも `tasks` に入れる。新規は `role` と `task`、継続は `continue` と `task`。
 * 実行の前に、ロールの存在、継続先の存在と形、実行中か、同じ継続先の重複を見る。
 * ここで拒んだものは 1 体も起こさない。
 */

import { Type, type Static } from 'typebox';
import { Check } from 'typebox/value';
import type { Role } from '../policy/types.ts';
import { roleOf } from '../run/place.ts';

const TaskSchema = Type.Object({
  /** 新規のときのロール名 */
  role: Type.Optional(Type.String({ minLength: 1 })),
  /** 継続のときの子の名前（`<ロール名>-NN`） */
  continue: Type.Optional(Type.String({ minLength: 1 })),
  task: Type.String({ minLength: 1 }),
});

/** ツールの引数。これをそのまま `registerTool` に渡す */
export const PARAMETERS = Type.Object({
  tasks: Type.Array(TaskSchema, { minItems: 1 }),
});

/** 実行できる 1 件 */
export type TaskRequest =
  | { readonly kind: 'new'; readonly role: Role; readonly task: string }
  | {
      readonly kind: 'continue';
      readonly name: string;
      readonly role: Role;
      readonly task: string;
    };

/** 受け付けたか、拒んだか。拒むときは理由を返す */
export type ParsedRequest =
  | { readonly ok: true; readonly tasks: readonly TaskRequest[] }
  | { readonly ok: false; readonly reason: string };

/** 判定に使う窓口 */
export interface RequestContext {
  readonly roles: readonly Role[];
  /** その名前の会話が残っているか */
  readonly conversationExists: (name: string) => boolean;
  /** その名前の子が走っているか */
  readonly running: (name: string) => boolean;
}

function reject(reason: string): ParsedRequest {
  return { ok: false, reason };
}

/** ロール名から設定を引く。知らなければ undefined */
function roleNamed(context: RequestContext, name: string): Role | undefined {
  return context.roles.find((role) => role.name === name);
}

/** 新規の 1 件。ロールがなければ理由を返す */
function newTask(context: RequestContext, role: string, task: string): TaskRequest | string {
  const found = roleNamed(context, role);
  if (found === undefined) {
    const known = context.roles.map((entry) => entry.name).join(', ');
    return `unknown role: ${role} (known: ${known})`;
  }
  return { kind: 'new', role: found, task };
}

/** 継続の 1 件。形・ロール・会話・実行中を見る */
function continueTask(context: RequestContext, name: string, task: string): TaskRequest | string {
  const role = roleOf(name);
  if (role === undefined) {
    return `not a subagent name: ${name} (expected <role>-<number>)`;
  }
  const found = roleNamed(context, role);
  if (found === undefined) {
    return `unknown role in the name: ${name}`;
  }
  if (!context.conversationExists(name)) {
    return `no such subagent in this session: ${name}`;
  }
  if (context.running(name)) {
    return `the subagent is still running: ${name}`;
  }
  return { kind: 'continue', name, role: found, task };
}

/** 1 件を読む。形が違えば理由を返す */
function oneTask(context: RequestContext, input: Static<typeof TaskSchema>): TaskRequest | string {
  const { role, continue: name, task } = input;
  if (role !== undefined && name !== undefined) {
    return `one task takes role or continue, not both (${role}, ${name})`;
  }
  if (role === undefined && name === undefined) {
    return 'one task needs role (new) or continue (existing)';
  }
  return name === undefined
    ? newTask(context, role ?? '', task)
    : continueTask(context, name, task);
}

/**
 * 引数を実行できるタスクにする。
 *
 * 同じ継続先が 2 件あれば、どちらを先に走らせるかで会話が変わる。実行前に拒む。
 */
export function parseRequest(input: unknown, context: RequestContext): ParsedRequest {
  if (!Check(PARAMETERS, input)) {
    return reject('tasks must be a non-empty array of {role|continue, task}');
  }
  const tasks: TaskRequest[] = [];
  const seen = new Set<string>();
  for (const entry of input.tasks) {
    const parsed = oneTask(context, entry);
    if (typeof parsed === 'string') {
      return reject(parsed);
    }
    if (parsed.kind === 'continue') {
      if (seen.has(parsed.name)) {
        return reject(`the same subagent is continued twice: ${parsed.name}`);
      }
      seen.add(parsed.name);
    }
    tasks.push(parsed);
  }
  return { ok: true, tasks };
}
