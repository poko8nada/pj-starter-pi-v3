// 同期設定の検証と、同期対象の収集・保護を行う。
import * as fs from 'node:fs';
import * as path from 'node:path';

/** プロダクトルートからの同期設定の相対パス */
export const SYNC_CONFIG_FILE = 'starter/config/sync.json';

/** 同期設定に置けるキー */
const REQUIRED_KEYS: ReadonlySet<string> = new Set(['starter', 'pull', 'push']);

/** 一括同期から守り、ファイルを直接指定したときだけ同期する設定ディレクトリ */
const CONFIG_DIR_PREFIXES: readonly string[] = [
  '.pi/config/',
  'tooling/config/',
  'starter/config/',
];

/** 読み込んだ同期設定 */
export interface SyncConfig {
  readonly starter: string;
  readonly pull: readonly string[];
  readonly push: readonly string[];
}

/** 片側のルートで展開した対象と、一致しなかった指定 */
export interface Resolved {
  readonly paths: readonly string[];
  readonly missing: readonly string[];
}

/** オブジェクトか（配列を除く） */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** glob のワイルドカードを含むか */
function hasWildcard(value: string): boolean {
  return (
    value.includes('*') ||
    value.includes('?') ||
    value.includes('[') ||
    value.includes(']') ||
    value.includes('{') ||
    value.includes('}')
  );
}

/** エラー本文に設定ファイルの位置を添える */
function withFile(message: string, file: string | undefined): string {
  return file === undefined ? message : `${message} (${file})`;
}

/** 対象の指定エラーを作る */
function invalidTarget(
  context: string,
  raw: string,
  detail: string,
  file: string | undefined,
): Error {
  return new Error(withFile(`invalid ${context} target "${raw}": ${detail}`, file));
}

/** 同期禁止のパスと理由を返す（禁止されていなければ null） */
function protectedReasonOf(rel: string): string | null {
  const parts = rel.split('/');
  if (parts.includes('node_modules')) {
    return 'node_modules is protected from sync';
  }
  if (parts.includes('.git')) {
    return '.git is protected from sync';
  }
  if (rel === 'issue/records' || rel.startsWith('issue/records/')) {
    return 'issue/records is protected from sync';
  }
  if (rel === SYNC_CONFIG_FILE || rel.startsWith(`${SYNC_CONFIG_FILE}/`)) {
    return `${SYNC_CONFIG_FILE} is protected from sync`;
  }
  if (
    rel === 'starter/product-ready/.starter' ||
    rel.startsWith('starter/product-ready/.starter/')
  ) {
    return 'starter/product-ready/.starter is protected from sync';
  }
  return null;
}

/** 同期禁止のパスか */
function isProtectedPath(rel: string): boolean {
  return protectedReasonOf(rel) !== null;
}

/** 設定ディレクトリの配下か */
function isConfigPath(rel: string): boolean {
  return CONFIG_DIR_PREFIXES.some((prefix) => rel.startsWith(prefix));
}

/** 対象 1 件のパスを検証し、前後の `./` と末尾の `/` を除いた形にそろえる */
function normalizeTarget(raw: unknown, context: string, file: string | undefined): string {
  if (typeof raw !== 'string') {
    throw invalidTarget(context, String(raw), 'expected a string', file);
  }
  if (raw.trim() === '') {
    throw invalidTarget(context, raw, 'empty path', file);
  }
  if (
    path.isAbsolute(raw) ||
    /^[A-Za-z]:[\\/]/u.test(raw) ||
    raw.startsWith('\\\\') ||
    raw.startsWith('~')
  ) {
    throw invalidTarget(context, raw, 'target must be relative to the project root', file);
  }
  let normalized = raw;
  while (normalized.startsWith('./')) {
    normalized = normalized.slice(2);
  }
  normalized = normalized.replace(/\/+$/u, '');
  if (normalized === '' || normalized === '.') {
    throw invalidTarget(context, raw, 'project root cannot be synced', file);
  }
  const segments = normalized.split('/');
  if (segments.includes('..')) {
    throw invalidTarget(context, raw, 'parent directory segments are not allowed', file);
  }
  const first = segments[0] ?? '';
  if (hasWildcard(first)) {
    throw invalidTarget(context, raw, 'glob must start with a concrete directory', file);
  }
  if (!hasWildcard(normalized)) {
    const reason = protectedReasonOf(normalized);
    if (reason !== null) {
      throw invalidTarget(context, normalized, reason, file);
    }
  }
  return normalized;
}

/** 方向別の対象一覧を検証する */
function validateTargets(
  value: unknown,
  context: string,
  file: string | undefined,
): readonly string[] {
  if (!Array.isArray(value)) {
    throw new Error(withFile(`the ${context} list must be an array of strings`, file));
  }
  const normalized: string[] = [];
  for (const item of value) {
    normalized.push(normalizeTarget(item, context, file));
  }
  return normalized;
}

/** プロダクトルートの同期設定の絶対パス */
export function syncConfigPath(root: string): string {
  return path.join(root, SYNC_CONFIG_FILE);
}

/** 方向別の設定を取り出す */
function directionOf(
  data: Record<string, unknown>,
  key: 'pull' | 'push',
  file: string,
): readonly string[] {
  if (!(key in data)) {
    throw new Error(withFile(`missing ${key} in the sync configuration`, file));
  }
  return validateTargets(data[key], key, file);
}

/**
 * 同期設定を読み込んで検証する。
 * 無い・読めない・JSON の構文が壊れている・形が不正なら、設定先を示すエラーで投げる。
 */
export function readSyncConfig(root: string): SyncConfig {
  const file = syncConfigPath(root);
  if (!fs.existsSync(file)) {
    throw new Error(`no such file: ${file}`);
  }
  let source: string;
  try {
    source = fs.readFileSync(file, 'utf8');
  } catch (error) {
    throw new Error(`the sync configuration cannot be read: ${file}`, { cause: error });
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(source);
  } catch (error) {
    throw new Error(`the sync configuration has invalid JSON: ${file}`, { cause: error });
  }
  if (!isRecord(parsed)) {
    throw new Error(withFile('the sync configuration must be an object', file));
  }
  const unknownKeys = Object.keys(parsed).filter((key) => !REQUIRED_KEYS.has(key));
  if (unknownKeys.length > 0) {
    throw new Error(
      withFile(`unknown keys in the sync configuration: ${unknownKeys.join(', ')}`, file),
    );
  }
  if (!('starter' in parsed)) {
    throw new Error(withFile('missing starter in the sync configuration', file));
  }
  const starter = parsed.starter;
  if (typeof starter !== 'string' || starter.trim() === '') {
    throw new Error(withFile('the starter must be a non-empty string', file));
  }
  const pull = directionOf(parsed, 'pull', file);
  const push = directionOf(parsed, 'push', file);
  return { starter, pull, push };
}

/** fs のエラーコードを返す */
function errorCodeOf(error: unknown): string | undefined {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = error.code;
    return typeof code === 'string' ? code : undefined;
  }
  return undefined;
}

/** エラーの本文を返す */
function errorMessageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** 存在しないことを表すエラーか */
function isMissingError(error: unknown): boolean {
  const code = errorCodeOf(error);
  return code === 'ENOENT' || code === 'ENOTDIR';
}

/** 辞書順に並べる */
function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

/** 重複を除いて辞書順に並べる */
function sorted(values: readonly string[]): readonly string[] {
  return [...new Set(values)].toSorted(compareText);
}

/** 1 ファイルを対象に加える（保護・設定ディレクトリの規則を適用する） */
function addFile(rel: string, direct: ReadonlySet<string>, files: Set<string>): void {
  if (isProtectedPath(rel)) {
    return;
  }
  if (isConfigPath(rel) && !direct.has(rel)) {
    return;
  }
  files.add(rel);
}

/** ディレクトリを先頭から再帰的に集める（リンクは辿らず、リンク自体も除く） */
function walkDirectory(
  sideRoot: string,
  relDir: string,
  direct: ReadonlySet<string>,
  files: Set<string>,
): void {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(path.join(sideRoot, relDir), { withFileTypes: true });
  } catch (error) {
    throw new Error(`cannot read source directory "${relDir}": ${errorMessageOf(error)}`, {
      cause: error,
    });
  }
  for (const entry of entries) {
    const childRel = `${relDir}/${entry.name}`;
    if (isProtectedPath(childRel) || entry.isSymbolicLink()) {
      continue;
    }
    if (entry.isDirectory()) {
      walkDirectory(sideRoot, childRel, direct, files);
      continue;
    }
    if (entry.isFile()) {
      addFile(childRel, direct, files);
    }
  }
}

/** 同期元の直接指定がリンクやリンク配下を通るなら拒否する */
function assertNoSourceSymbolicLink(sideRoot: string, rel: string): void {
  let current = sideRoot;
  for (const segment of rel.split('/')) {
    current = path.join(current, segment);
    let stat: fs.Stats;
    try {
      stat = fs.lstatSync(current);
    } catch (error) {
      if (isMissingError(error)) {
        return;
      }
      throw new Error(`cannot read source "${rel}": ${errorMessageOf(error)}`, { cause: error });
    }
    if (stat.isSymbolicLink()) {
      throw new Error(`the sync source is a symbolic link: ${rel}`);
    }
  }
}

/** 文字列の指定を 1 件展開する。一致したら true、存在しなければ false */
function collectLiteral(
  sideRoot: string,
  rel: string,
  direct: ReadonlySet<string>,
  files: Set<string>,
): boolean {
  assertNoSourceSymbolicLink(sideRoot, rel);
  let stat: fs.Stats;
  try {
    stat = fs.lstatSync(path.join(sideRoot, rel));
  } catch (error) {
    if (isMissingError(error)) {
      return false;
    }
    throw new Error(`cannot read source "${rel}": ${errorMessageOf(error)}`, { cause: error });
  }
  if (stat.isSymbolicLink()) {
    throw new Error(`the sync source is a symbolic link: ${rel}`);
  }
  if (stat.isDirectory()) {
    walkDirectory(sideRoot, rel, direct, files);
    return true;
  }
  if (stat.isFile()) {
    addFile(rel, direct, files);
  }
  return true;
}

/** glob を展開して集める。一致する項目が 1 件もなければ false */
function collectGlob(
  sideRoot: string,
  pattern: string,
  direct: ReadonlySet<string>,
  files: Set<string>,
): boolean {
  let entries: fs.Dirent[];
  try {
    entries = fs.globSync(pattern, {
      cwd: sideRoot,
      withFileTypes: true,
      followSymlinks: false,
      exclude: ['**/node_modules/**', '**/.git/**'],
    });
  } catch (error) {
    throw new Error(`cannot collect source "${pattern}": ${errorMessageOf(error)}`, {
      cause: error,
    });
  }
  if (entries.length === 0) {
    return false;
  }
  for (const entry of entries) {
    const full = path.resolve(sideRoot, entry.parentPath, entry.name);
    const rel = path.relative(sideRoot, full).split(path.sep).join('/');
    if (rel === '' || rel === '.') {
      continue;
    }
    if (isProtectedPath(rel) || entry.isSymbolicLink()) {
      continue;
    }
    if (entry.isDirectory()) {
      walkDirectory(sideRoot, rel, direct, files);
      continue;
    }
    if (entry.isFile()) {
      addFile(rel, direct, files);
    }
  }
  return true;
}

/**
 * 一覧の項目を片側のルートで展開する。
 * 一致しない指定は missing に入れ、ファイルは辞書順の重複なしで返す。
 */
export function collect(sideRoot: string, patterns: readonly string[]): Resolved {
  const normalized = validateTargets(patterns, 'sync', undefined);
  const direct = new Set(normalized.filter((rel) => !hasWildcard(rel)));
  const files = new Set<string>();
  const missing: string[] = [];
  const processed = new Set<string>();
  for (const rel of normalized) {
    if (processed.has(rel)) {
      continue;
    }
    processed.add(rel);
    const found = hasWildcard(rel)
      ? collectGlob(sideRoot, rel, direct, files)
      : collectLiteral(sideRoot, rel, direct, files);
    if (!found) {
      missing.push(rel);
    }
  }
  return { paths: sorted([...files]), missing: sorted(missing) };
}
