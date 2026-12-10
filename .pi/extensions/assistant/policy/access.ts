/**
 * 子の道具の呼び出しを、親が渡した許可と突き合わせる判定。
 *
 * 書く道具は許可されたパスだけ、bash は許可された接頭辞だけにする。読みは縛らないが、
 * 秘密のファイル（`.env`、`.envrc`、`*.pem`、`*.key`）は読ませない。
 *
 * 判定は**解決後のパス**で行う。`../` や symlink で許可の外に出る書き込みを通さない。
 * bash は `;`、`&`、`|`、改行で単純なコマンドに割り、**1 つでも許可外なら全体を拒む**。
 * `$(`、backtick、`${` を含むコマンドは、値が決まらないので通さない。
 *
 * 判定できないものは通さない（fail-closed）。コマンドやパスが文字列でない、パスを解決できない、
 * 台帳（環境変数）を読めない、のいずれも拒否にする。
 */

import { basename, dirname, isAbsolute, join, matchesGlob, relative, resolve } from 'node:path';
import { realpathSync } from 'node:fs';
import { Type, type Static } from 'typebox';
import { Check } from 'typebox/value';
import { errorCode } from '../error.ts';

/** 秘密とみなす名前 */
export const SECRET_NAMES = ['.env', '.envrc', '*.pem', '*.key'] as const;

/** 読むだけの道具。これ以外はパスを受けるものとして扱い、パスがなければ拒む */
const READ_ONLY: ReadonlySet<string> = new Set(['read', 'ls', 'find', 'grep']);

const SetLimitsSchema = Type.Object({
  paths: Type.Array(Type.String({ minLength: 1 })),
  bash: Type.Array(Type.String({ minLength: 1 })),
});

/** 許可の中身。形は 1 つのスキーマから導く */
type SetLimits = Static<typeof SetLimitsSchema>;

/** 親が渡す許可。何も渡されていない場合は `open` */
export type Limits =
  | { readonly state: 'open' }
  | { readonly state: 'broken' }
  | ({ readonly state: 'set' } & SetLimits);

/** 何も渡されていない（assistant 以外から起動された） */
export const OPEN: Limits = { state: 'open' };

/** 道具の入力のうち、判定に使う所だけ */
export interface ToolInput {
  readonly path?: unknown;
  readonly command?: unknown;
}

/** 実体のパスを返す窓口。解決できなければ投げる */
export type RealPath = (path: string) => string;

/** 判定に要る材料。`realpath` を差し替えられるので、判定は I/O を持たない */
export interface Access {
  readonly cwd: string;
  readonly limits: Limits;
  readonly realpath: RealPath;
}

/**
 * 親が渡した許可を読む。読めなければ `broken`（親のバグ）。
 *
 * `broken` は書く道具と bash を止める。読みは通す（調べられないと理由を報告できない）。
 */
export function parseLimits(text: string | undefined): Limits {
  if (text === undefined || text.trim() === '') {
    return OPEN;
  }
  let document: unknown;
  try {
    document = JSON.parse(text);
  } catch {
    return { state: 'broken' };
  }
  if (!Check(SetLimitsSchema, document)) {
    return { state: 'broken' };
  }
  return { state: 'set', paths: document.paths, bash: document.bash };
}

/** 1 つの名前が規則に合うか。`*.x` は接尾辞、それ以外は完全一致 */
function matchesName(name: string, pattern: string): boolean {
  if (pattern.startsWith('*.')) {
    return name.endsWith(pattern.slice(1));
  }
  return name === pattern;
}

/** 解決後のパスが秘密のファイルを指すか */
export function isSecretPath(resolved: string): boolean {
  return SECRET_NAMES.some((pattern) => matchesName(basename(resolved), pattern));
}

/**
 * 実体のパスに揃える。存在しないパスは、存在する最も近い親を解決して残りを継ぐ。
 *
 * 「存在しない」（`ENOENT`）と「ディレクトリでない」（`ENOTDIR`）だけを継ぐ。
 * 権限やループの失敗は、判定できないので投げる（呼び出し側が拒否にする）。
 */
export function realPath(path: string): string {
  let current = resolve(path);
  const rest: string[] = [];
  for (;;) {
    try {
      const real = realpathSync(current);
      return rest.length === 0 ? real : join(real, ...rest.toReversed());
    } catch (error) {
      const code = errorCode(error);
      if (code !== 'ENOENT' && code !== 'ENOTDIR') {
        throw error;
      }
      const parent = dirname(current);
      if (parent === current) {
        return resolve(path);
      }
      rest.push(basename(current));
      current = parent;
    }
  }
}

/**
 * 書ける所か。`resolved` と `cwd` はどちらも解決済みのパス。
 *
 * パターンは cwd からの相対で、ファイル・ディレクトリ・glob。
 */
export function pathAllowed(resolved: string, cwd: string, patterns: readonly string[]): boolean {
  if (patterns.length === 0) {
    return true;
  }
  const under = relative(cwd, resolved);
  if (under === '') {
    return true;
  }
  if (under === '..' || under.startsWith('../')) {
    return false;
  }
  return patterns.some(
    (pattern) =>
      under === pattern || under.startsWith(`${pattern}/`) || matchesGlob(under, pattern),
  );
}

/** 値が決まらない展開を含むか。中身を推測せず止める */
function hasUnresolved(segment: string): boolean {
  return segment.includes('$(') || segment.includes('${') || segment.includes('`');
}

/**
 * コマンドを単純なコマンドに割る。引用符の外の `;`、`&`、`|`、改行が区切り。
 *
 * `2>&1` の `&` は区切りにしない（直前が `>`）。引用符の中の演算子も区切りにしない。
 */
export function segmentsOf(command: string): string[] {
  const segments: string[] = [];
  let current = '';
  let quote: '"' | "'" | undefined;
  for (let index = 0; index < command.length; index += 1) {
    const char = command[index] ?? '';
    if (quote !== undefined) {
      current += char;
      if (char === quote) {
        quote = undefined;
      }
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      current += char;
      continue;
    }
    if (char === '\\') {
      current += char + (command[index + 1] ?? '');
      index += 1;
      continue;
    }
    const previous = command[index - 1] ?? '';
    if ((char === ';' || char === '&' || char === '|' || char === '\n') && previous !== '>') {
      if (current.trim() !== '') {
        segments.push(current.trim());
      }
      current = '';
      continue;
    }
    current += char;
  }
  if (current.trim() !== '') {
    segments.push(current.trim());
  }
  return segments;
}

/**
 * 打てるコマンドか。接頭辞が語として一致するかだけを見る。
 *
 * どの単純なコマンドも許可されていなければ false。1 つでも外れれば全体を拒む。
 * 接頭辞が空なら接頭辞では縛らないが、値が決まらない展開は通さない。
 */
export function commandAllowed(command: string, prefixes: readonly string[]): boolean {
  const segments = segmentsOf(command);
  if (segments.length === 0) {
    return false;
  }
  for (const segment of segments) {
    if (hasUnresolved(segment)) {
      return false;
    }
    if (prefixes.length === 0) {
      continue;
    }
    if (!prefixes.some((prefix) => segment === prefix || segment.startsWith(`${prefix} `))) {
      return false;
    }
  }
  return true;
}

/** bash のコマンドを、パスとして見る語に割る。引用符と `--` は落とす */
function commandTokens(command: string): string[] {
  return segmentsOf(command)
    .flatMap((segment) => segment.split(/\s+/))
    .map((token) => token.replaceAll('"', '').replaceAll("'", ''))
    .filter((token) => token !== '' && token !== '--');
}

/** 入力のパス。無い・読めない・読める、のどれか */
type PathInput =
  | { readonly kind: 'none' }
  | { readonly kind: 'bad' }
  | { readonly kind: 'ok'; readonly value: string };

/** 入力をパスの種類に分ける */
function pathOf(input: ToolInput): PathInput {
  const value = input.path;
  if (value === undefined) {
    return { kind: 'none' };
  }
  return typeof value === 'string' && value !== '' ? { kind: 'ok', value } : { kind: 'bad' };
}

/** cwd からの相対を絶対にする */
function absolute(path: string, cwd: string): string {
  return isAbsolute(path) ? path : resolve(cwd, path);
}

/** パスを解決して、秘密かどうかを見る。解決できなければ投げる */
function isSecretAt(path: string, access: Access): boolean {
  return isSecretPath(access.realpath(absolute(path, access.cwd)));
}

/** 1 つの道具呼び出しを判定する。解決に失敗したら投げる */
function judgeAccess(tool: string, input: ToolInput, access: Access): string | undefined {
  const path = pathOf(input);
  if (path.kind === 'bad') {
    return 'blocked: the path is not a string (assistant-guard)';
  }
  if (path.kind === 'ok' && isSecretAt(path.value, access)) {
    return `blocked: ${path.value} is a secret (assistant-guard)`;
  }
  if (tool === 'bash') {
    const command = input.command;
    if (typeof command !== 'string' || command.trim() === '') {
      return 'blocked: the command is not a string (assistant-guard)';
    }
    for (const token of commandTokens(command)) {
      if (isSecretAt(token, access)) {
        return `blocked: ${token} is a secret (assistant-guard)`;
      }
    }
    if (access.limits.state === 'open') {
      return undefined;
    }
    if (access.limits.state === 'broken') {
      return 'blocked: the role policy could not be read (assistant-guard)';
    }
    return commandAllowed(command, access.limits.bash)
      ? undefined
      : `blocked: the command is not allowed: ${command} (assistant-guard)`;
  }
  if (READ_ONLY.has(tool)) {
    return undefined;
  }
  if (path.kind !== 'ok') {
    return 'blocked: the tool takes a path, but none was given (assistant-guard)';
  }
  if (access.limits.state === 'open') {
    return undefined;
  }
  if (access.limits.state === 'broken') {
    return 'blocked: the role policy could not be read (assistant-guard)';
  }
  const cwd = access.realpath(access.cwd);
  return pathAllowed(access.realpath(absolute(path.value, access.cwd)), cwd, access.limits.paths)
    ? undefined
    : `blocked: the path is not allowed: ${path.value} (assistant-guard)`;
}

/**
 * 1 つの道具呼び出しを通すか拒むか。拒むときは理由の文を返す。
 *
 * 子は `assistant` を呼べない。子に渡す道具から外すのに加え、名前でも止める。
 * パスの解決に失敗した場合も、通さずに理由を返す。
 */
export function judgeToolCall(tool: string, input: ToolInput, access: Access): string | undefined {
  if (tool === 'assistant' || tool.startsWith('assistant_')) {
    return 'blocked: a child cannot call assistant (assistant-guard)';
  }
  try {
    return judgeAccess(tool, input, access);
  } catch {
    return 'blocked: the path could not be resolved (assistant-guard)';
  }
}
