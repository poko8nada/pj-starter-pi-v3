/**
 * ロール設定（`types.json`）の読み込み。
 *
 * ロールは子の走り方の一式を持つ。モデルの候補、使わせるツール、実行場所、書けるパス、
 * 打てる bash、上限、役割の文。呼び出し側が選べるのはロールの名前だけ。
 *
 * ツール名は、そのとき pi が公開している名前（`pi.getAllTools()`）と突き合わせる。
 * 名前をここに並べないのは、pi が道具を入れ替えたときに一覧が古くなるため。
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Type, type Static } from 'typebox';
import { Check, Errors } from 'typebox/value';

export const CONFIG_FILE = 'types.json';

const LimitsSchema = Type.Object({
  /** ターン数の上限。0 以下は許さない */
  turns: Type.Integer({ minimum: 1 }),
  /** 出力トークンの上限。0 以下は許さない */
  output: Type.Integer({ minimum: 1 }),
});

const RoleSchema = Type.Object({
  name: Type.String({ minLength: 1 }),
  /** 試す順のモデル。空なら親と同じ設定で走る */
  models: Type.Array(Type.String({ minLength: 1 })),
  /** モデルに公開するツール。空は許さない（指定なしで親のツールが通るため） */
  tools: Type.Array(Type.String({ minLength: 1 }), { minItems: 1 }),
  /** 専用ワークツリーで走らせるか */
  worktree: Type.Boolean(),
  /** 書ける場所。空なら書く場所を縛らない */
  paths: Type.Array(Type.String({ minLength: 1 })),
  /** 打てるコマンドの接頭辞。空ならコマンドを縛らない */
  bash: Type.Array(Type.String({ minLength: 1 })),
  limits: LimitsSchema,
  /** システムプロンプトへの追記。なければ素の子になる */
  role: Type.Optional(Type.String({ minLength: 1 })),
});

const RolesSchema = Type.Object({ types: Type.Array(RoleSchema, { minItems: 1 }) });

export type Limits = Static<typeof LimitsSchema>;
export type Role = Static<typeof RoleSchema>;

/** 設定の誤りの種類 */
export type TypesFailure =
  | 'invalid-json'
  | 'bad-shape'
  | 'duplicate-name'
  | 'unknown-tool'
  | 'unknown-role'
  | 'unreadable-config';

/** 設定の誤り。文面は人が直すためのもの、種類はテストと分岐のため */
export class TypesError extends Error {
  readonly code: TypesFailure;

  constructor(code: TypesFailure, message: string, options?: { readonly cause?: unknown }) {
    super(`assistant types: ${message}`, options);
    this.code = code;
  }
}

/**
 * 本文をロールの一覧にする。壊れていれば例外を投げる。
 *
 * `available` は pi が公開しているツールの名前。知らない名前は、子を起こす前に打ち間違いとして止める。
 */
export function parseRoles(text: string, available: ReadonlySet<string>): readonly Role[] {
  let document: unknown;
  try {
    document = JSON.parse(text);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new TypesError('invalid-json', `the config is not valid JSON (${detail})`);
  }
  if (!Check(RolesSchema, document)) {
    const first = Errors(RolesSchema, document)[0];
    const at =
      first === undefined
        ? 'types'
        : `types.${first.instancePath.replace(/^\//, '').replaceAll('/', '.')}`;
    throw new TypesError(
      'bad-shape',
      `${at} ${first?.message ?? 'does not match the schema'} (got ${JSON.stringify(document)})`,
    );
  }
  const seen = new Set<string>();
  for (const role of document.types) {
    if (seen.has(role.name)) {
      throw new TypesError('duplicate-name', `the role name is duplicated: ${role.name}`);
    }
    seen.add(role.name);
    for (const tool of role.tools) {
      if (!available.has(tool)) {
        throw new TypesError(
          'unknown-tool',
          `types.${role.name}.tools has a tool this pi does not offer: ${tool} (offered: ${[...available].join(', ')})`,
        );
      }
    }
  }
  return document.types;
}

/** `<dir>/types.json` を読んでロールの一覧にする。毎回読む */
export function loadRoles(dir: string, available: ReadonlySet<string>): readonly Role[] {
  const file = join(dir, CONFIG_FILE);
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new TypesError('unreadable-config', `could not read ${file} (${detail})`, {
      cause: error,
    });
  }
  return parseRoles(text, available);
}

/** 名前からロールを引く。知らない名前は例外を投げる */
export function resolveRole(roles: readonly Role[], name: string): Role {
  const found = roles.find((role) => role.name === name);
  if (found === undefined) {
    const known = roles.map((role) => role.name).join(', ');
    throw new TypesError('unknown-role', `unknown role: ${name} (known: ${known})`);
  }
  return found;
}
