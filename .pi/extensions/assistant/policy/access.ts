/**
 * 子の道具の呼び出しを、親が渡した許可と突き合わせる判定。
 *
 * 書く道具は許可されたパスだけ、bash は許可された接頭辞だけにする。読みは縛らないが、
 * 秘密のファイル（`.env`、`.envrc`、`*.pem`、`*.key`）は読ませない。
 *
 * 判定は**解決後のパス**で行う。`../` や symlink で許可の外に出る書き込みを通さない。
 * bash は `;`、`&&`、`||`、`|`、改行で単純なコマンドに割り、**1 つでも許可外なら全体を拒む**。
 * `$(`、backtick、`${` を含むコマンドは、値が決まらないので通さない。
 *
 * 書く側の判定は、読むだけと分かっている道具（`read`、`ls`、`find`、`grep`）以外に当てる。
 * 知らない道具を読む側と決めつけないため。
 */

import { realpathSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, matchesGlob, relative, resolve } from 'node:path';
import { Type } from 'typebox';
import { Check } from 'typebox/value';

/** 秘密とみなす名前 */
export const SECRET_NAMES = ['.env', '.envrc', '*.pem', '*.key'] as const;

/** 読むだけの道具。これ以外でパスを受ける道具は、書くものとして許可を見る */
const READ_ONLY: ReadonlySet<string> = new Set(['read', 'ls', 'find', 'grep']);

/** 親が渡す許可。何も渡されていない場合は `open` */
export type Limits =
  | { readonly state: 'open' }
  | { readonly state: 'broken' }
  | { readonly state: 'set'; readonly paths: readonly string[]; readonly bash: readonly string[] };

/** 何も渡されていない（assistant 以外から起動された） */
export const OPEN: Limits = { state: 'open' };

/** 道具の入力のうち、判定に使う所だけ */
export interface ToolInput {
  readonly path?: unknown;
  readonly command?: unknown;
}

const LimitsSchema = Type.Object({
  paths: Type.Array(Type.String({ minLength: 1 })),
  bash: Type.Array(Type.String({ minLength: 1 })),
});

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
  if (!Check(LimitsSchema, document)) {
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

/**
 * パスが秘密を指すか。**解決後の絶対パス**で見る。
 *
 * 解決できない場合（存在しない）は、解決前のベース名で見る。bash の語は `cat` のように
 * 存在しないものも含むので、実体がないことを理由に止めはしない。名前が秘密なら止める。
 */
export function isSecretPath(path: string, cwd: string): boolean {
  const absolute = isAbsolute(path) ? path : resolve(cwd, path);
  let name: string;
  try {
    name = basename(realpathSync(absolute));
  } catch {
    name = basename(absolute);
  }
  return SECRET_NAMES.some((pattern) => matchesName(name, pattern));
}

/**
 * 実体のパスに揃える。存在しないパスは、存在する最も近い親を解決して残りを継ぐ。
 *
 * 許可の内側にある symlink が外を指していても、行き先で判定できる。
 */
export function realTarget(path: string): string {
  let current = resolve(path);
  const rest: string[] = [];
  for (;;) {
    try {
      const real = realpathSync(current);
      return rest.length === 0 ? real : join(real, ...rest.toReversed());
    } catch {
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
 * 書ける所か。パターンは cwd からの相対で、ファイル・ディレクトリ・glob。
 *
 * 解決してから相対に直すので、`../` や外を指す symlink はどのパターンにも合わない。
 */
export function pathAllowed(target: string, cwd: string, patterns: readonly string[]): boolean {
  if (patterns.length === 0) {
    return true;
  }
  const absolute = realTarget(isAbsolute(target) ? target : resolve(cwd, target));
  const under = relative(realTarget(cwd), absolute);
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

/** 道具の入力から、パスとして見る語を取り出す */
function pathsOf(tool: string, input: ToolInput): string[] {
  if (tool === 'bash') {
    return typeof input.command === 'string' ? commandTokens(input.command) : [];
  }
  return typeof input.path === 'string' && input.path !== '' ? [input.path] : [];
}

/** 書く道具と bash に、親の許可を当てる */
function judgeLimits(
  tool: string,
  input: ToolInput,
  cwd: string,
  limits: Limits,
): string | undefined {
  const runs = tool === 'bash';
  const writes = !READ_ONLY.has(tool);
  if (!writes && !runs) {
    return undefined;
  }
  if (limits.state === 'open') {
    return undefined;
  }
  if (limits.state === 'broken') {
    return '実行できない: 親の許可を読めなかった（assistant-guard）';
  }
  if (runs) {
    const command = typeof input.command === 'string' ? input.command : undefined;
    if (command === undefined) {
      return undefined;
    }
    if (!commandAllowed(command, limits.bash)) {
      return `打てない: ${command} は許可されていない（assistant-guard）`;
    }
    return undefined;
  }
  for (const path of pathsOf(tool, input)) {
    if (!pathAllowed(path, cwd, limits.paths)) {
      return `書けない: ${path} は許可されていない（assistant-guard）`;
    }
  }
  return undefined;
}

/**
 * 1 つの道具呼び出しを通すか拒むか。拒むときは理由の文を返す。
 *
 * 子は `assistant` を呼べない。子に渡す道具から外すのに加え、名前でも止める。
 */
export function judgeToolCall(
  tool: string,
  input: ToolInput,
  cwd: string,
  limits: Limits = OPEN,
): string | undefined {
  if (tool === 'assistant' || tool.startsWith('assistant_')) {
    return '呼べない: 子は assistant を呼べない（assistant-guard）';
  }
  for (const path of pathsOf(tool, input)) {
    if (isSecretPath(path, cwd)) {
      return `読めない: ${path} は秘密として扱う（assistant-guard）`;
    }
  }
  return judgeLimits(tool, input, cwd, limits);
}
