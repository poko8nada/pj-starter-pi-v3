/**
 * `assistant` の入力を、実行できるタスクに直す。
 *
 * 1 件でも複数件でも `tasks` に入れる。新規は `role` と `task`、継続は `continue` と `task`。
 * 実行の前に、ロールの存在、継続先の存在と形、実行中か、同じ継続先の重複を見る。
 * ここで拒んだものは 1 体も起こさない。
 *
 * 拒否は種類（`failure`）で返す。文は表示のために `failureMessage` が組み立てる。
 */

import { Type, type Static } from 'typebox';
import { Check } from 'typebox/value';
import { findRole, type Role } from '../policy/types.ts';
import { roleOf } from '../run/place.ts';

/** 新規のタスク。ロール名と指示 */
const NewTask = Type.Object(
  {
    role: Type.String({ minLength: 1 }),
    task: Type.String({ minLength: 1 }),
  },
  { additionalProperties: false },
);

/** 継続のタスク。子の名前（`<ロール名>-NN`）と指示 */
const ContinueTask = Type.Object(
  {
    continue: Type.String({ minLength: 1 }),
    task: Type.String({ minLength: 1 }),
  },
  { additionalProperties: false },
);

const TaskSchema = Type.Union([NewTask, ContinueTask]);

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

/** 拒否の種類 */
export type RequestFailure =
  | 'bad-shape'
  | 'unknown-role'
  | 'bad-name'
  | 'unknown-role-in-name'
  | 'no-such-subagent'
  | 'still-running'
  | 'duplicate-continue';

/** 拒否。`detail` はその種類で指す値（名前やロール名） */
export interface Rejection {
  readonly failure: RequestFailure;
  readonly detail: string;
}

/** 受け付けたか、拒んだか */
export type ParsedRequest =
  | { readonly ok: true; readonly tasks: readonly TaskRequest[] }
  | ({ readonly ok: false } & Rejection);

/** 拒否の文（英語）。表示の契約はここだけ */
const FAILURE_MESSAGES: Record<RequestFailure, (detail: string) => string> = {
  'bad-shape': () => 'tasks must be a non-empty array of {role|continue, task}',
  'unknown-role': (detail) => `unknown role: ${detail}`,
  'bad-name': (detail) => `not a subagent name: ${detail} (expected <role>-<number>)`,
  'unknown-role-in-name': (detail) => `unknown role in the name: ${detail}`,
  'no-such-subagent': (detail) => `no such subagent in this session: ${detail}`,
  'still-running': (detail) => `the subagent is still running: ${detail}`,
  'duplicate-continue': (detail) => `the same subagent is continued twice: ${detail}`,
};

/** 拒否の文（英語） */
export function failureMessage(rejection: Rejection): string {
  return FAILURE_MESSAGES[rejection.failure](rejection.detail);
}

/** 判定に使う窓口 */
export interface RequestContext {
  readonly roles: readonly Role[];
  /** その名前の会話が残っているか */
  readonly conversationExists: (name: string) => boolean;
  /** その名前の子が走っているか */
  readonly running: (name: string) => boolean;
}

/** 新規の 1 件。ロールがなければ拒否を返す */
function newTask(context: RequestContext, role: string, task: string): TaskRequest | Rejection {
  const found = findRole(context.roles, role);
  if (found === undefined) {
    return { failure: 'unknown-role', detail: role };
  }
  return { kind: 'new', role: found, task };
}

/** 継続の 1 件。形・ロール・会話・実行中を見る */
function continueTask(
  context: RequestContext,
  name: string,
  task: string,
): TaskRequest | Rejection {
  const role = roleOf(name);
  if (role === undefined) {
    return { failure: 'bad-name', detail: name };
  }
  const found = findRole(context.roles, role);
  if (found === undefined) {
    return { failure: 'unknown-role-in-name', detail: name };
  }
  if (!context.conversationExists(name)) {
    return { failure: 'no-such-subagent', detail: name };
  }
  if (context.running(name)) {
    return { failure: 'still-running', detail: name };
  }
  return { kind: 'continue', name, role: found, task };
}

/** 1 件を読む。形はスキーマが保証するので、新規か継続かだけを見る */
function oneTask(
  context: RequestContext,
  input: Static<typeof TaskSchema>,
): TaskRequest | Rejection {
  return 'role' in input
    ? newTask(context, input.role, input.task)
    : continueTask(context, input.continue, input.task);
}

/** 拒否か、実行できる 1 件か */
function isRejection(value: TaskRequest | Rejection): value is Rejection {
  return 'failure' in value;
}

/**
 * 引数を実行できるタスクにする。
 *
 * 同じ継続先が 2 件あれば、どちらを先に走らせるかで会話が変わる。実行前に拒む。
 */
export function parseRequest(input: unknown, context: RequestContext): ParsedRequest {
  if (!Check(PARAMETERS, input)) {
    return { ok: false, failure: 'bad-shape', detail: '' };
  }
  const tasks: TaskRequest[] = [];
  const seen = new Set<string>();
  for (const entry of input.tasks) {
    const parsed = oneTask(context, entry);
    if (isRejection(parsed)) {
      return { ok: false, ...parsed };
    }
    if (parsed.kind === 'continue') {
      if (seen.has(parsed.name)) {
        return { ok: false, failure: 'duplicate-continue', detail: parsed.name };
      }
      seen.add(parsed.name);
    }
    tasks.push(parsed);
  }
  return { ok: true, tasks };
}
