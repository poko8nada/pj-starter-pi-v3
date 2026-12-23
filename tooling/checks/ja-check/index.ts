// ja-check: report banned Japanese words in staged files.
// Usage: node tooling/checks/ja-check/index.ts <file1> <file2> ...
// Mechanism: reads tooling/config/ja-check.json with fs.readFileSync and JSON.parse,
// outputs header, per-hit context lines, No findings or No config lines, closing counts.
// Skips files matching exclude without reading.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';

/** ja-check の設定である。 */
export interface JaCheckConfig {
  readonly error: Readonly<Record<string, string>>;
  readonly warn: Readonly<Record<string, string>>;
  readonly exception: readonly string[];
  readonly exclude: readonly string[];
}

/** ja-check の実行結果である。 */
export type JaCheckResult =
  | { readonly kind: 'skipped'; readonly output: string; readonly exitCode: 0 }
  | { readonly kind: 'no-config'; readonly output: string; readonly exitCode: 0 }
  | {
      readonly kind: 'invalid-config';
      readonly output: string;
      readonly error: string;
      readonly exitCode: 1;
    }
  | { readonly kind: 'completed'; readonly output: string; readonly exitCode: 0 | 1 };

interface LoadedConfig {
  readonly kind: 'loaded';
  readonly config: JaCheckConfig;
  readonly configRelPosix: string;
}

type ConfigLoadResult =
  | LoadedConfig
  | Exclude<JaCheckResult, { readonly kind: 'completed' } | { readonly kind: 'skipped' }>;

interface ScanCounts {
  readonly errors: number;
  readonly warns: number;
}

const HEADER_1 =
  'ja-check: Report to the owner. warn needs judgement (commit continues); error must be fixed (commit stops).';
const HEADER_2 = 'ja-check: Replacements are ideas; judge by context and content.';
const INVALID_CONFIG = 'ja-check.json is not valid JSON';

/** オブジェクトか判定する。 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 設定を検証して読む。 */
function parseConfig(raw: unknown): JaCheckConfig | null {
  if (!isRecord(raw)) {
    return null;
  }
  const keys = Object.keys(raw);
  if (
    keys.length !== 4 ||
    !keys.includes('error') ||
    !keys.includes('warn') ||
    !keys.includes('exception') ||
    !keys.includes('exclude')
  ) {
    return null;
  }
  const rawError = raw['error'];
  const rawWarn = raw['warn'];
  const rawException = raw['exception'];
  const rawExclude = raw['exclude'];
  if (!isRecord(rawError) || !isRecord(rawWarn)) {
    return null;
  }
  if (!Array.isArray(rawException) || !Array.isArray(rawExclude)) {
    return null;
  }
  const exception: string[] = [];
  for (const word of rawException) {
    if (typeof word !== 'string') {
      return null;
    }
    exception.push(word);
  }
  const exclude: string[] = [];
  for (const pattern of rawExclude) {
    if (typeof pattern !== 'string') {
      return null;
    }
    exclude.push(pattern);
  }
  const error: Record<string, string> = {};
  for (const [word, replacement] of Object.entries(rawError)) {
    if (typeof replacement !== 'string') {
      return null;
    }
    error[word] = replacement;
  }
  const warn: Record<string, string> = {};
  for (const [word, replacement] of Object.entries(rawWarn)) {
    if (typeof replacement !== 'string') {
      return null;
    }
    warn[word] = replacement;
  }
  return { error, warn, exception, exclude };
}

/**
 * Argument may be relative or absolute.
 * Converts to a relative path from the repo root with `/` separators,
 * then matches against each `exclude` pattern and the config file itself.
 */
function realpathOr(value: string): string {
  try {
    return fs.realpathSync(value);
  } catch {
    return value;
  }
}

function isExcluded(
  root: string,
  config: JaCheckConfig,
  configRelPosix: string,
  file: string,
): boolean {
  const abs = path.isAbsolute(file) ? file : path.join(root, file);
  const relPosix = path.relative(realpathOr(root), realpathOr(abs)).split(path.sep).join('/');
  if (relPosix === configRelPosix) {
    return true;
  }
  for (const pattern of config.exclude) {
    const posixPattern = pattern.split(path.sep).join('/');
    if (path.matchesGlob(relPosix, posixPattern)) {
      return true;
    }
  }
  return false;
}

// True when the hit at `at` with length `word.length` lies inside an exception word.
// L is the exception length, N is the hit length; check each k in 0..L-N
// whether line.slice(at - k, at - k + L) equals the exception word.
export function isCovered(
  line: string,
  at: number,
  word: string,
  exceptions: readonly string[],
): boolean {
  const hitLen = word.length;
  for (const exception of exceptions) {
    const len = exception.length;
    if (len < hitLen) {
      continue;
    }
    for (let k = 0; k <= len - hitLen; k += 1) {
      const start = at - k;
      if (start < 0 || start + len > line.length) {
        continue;
      }
      if (line.slice(start, start + len) === exception) {
        return true;
      }
    }
  }
  return false;
}

// Index of word in line outside matching quotes that hold only the word
// and outside exception words, -1 when absent.
function findUnquoted(line: string, word: string, exceptions: readonly string[]): number {
  let from = 0;
  while (true) {
    const at = line.indexOf(word, from);
    if (at === -1) {
      return -1;
    }
    const before = line[at - 1];
    const after = line[at + word.length];
    const quoted = (before === "'" || before === '"' || before === '`') && before === after;
    if (!quoted && !isCovered(line, at, word, exceptions)) {
      return at;
    }
    from = at + word.length;
  }
}

/** 検出箇所の前後を短く表示する。 */
function contextSnippet(line: string, word: string, at: number): string {
  const before = line.slice(Math.max(0, at - 10), at);
  const after = line.slice(at + word.length, at + word.length + 10);
  return `(…${before}[${word}]${after}…)`;
}

/** 設定を読み込む。 */
function loadConfig(root: string, fileCount: number): ConfigLoadResult {
  const headers = `${HEADER_1}\n${HEADER_2}`;
  const configPath = path.join(root, 'tooling', 'config', 'ja-check.json');
  let text: string;
  try {
    text = fs.readFileSync(configPath, 'utf8');
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return {
        kind: 'no-config',
        output: [
          headers,
          'ja-check: No config.',
          `ja-check: ${fileCount} files, error 0, warn 0.`,
        ].join('\n'),
        exitCode: 0,
      };
    }
    return { kind: 'invalid-config', output: headers, error: INVALID_CONFIG, exitCode: 1 };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { kind: 'invalid-config', output: headers, error: INVALID_CONFIG, exitCode: 1 };
  }
  const config = parseConfig(raw);
  if (config === null) {
    return { kind: 'invalid-config', output: headers, error: INVALID_CONFIG, exitCode: 1 };
  }
  return {
    kind: 'loaded',
    config,
    configRelPosix: path.relative(root, configPath).split(path.sep).join('/'),
  };
}

/** 1 ファイルの内容を走査する。 */
function scanContent(
  file: string,
  content: string,
  config: JaCheckConfig,
  lines: string[],
): ScanCounts {
  const errorEntries = Object.entries(config.error);
  const warnEntries = Object.entries(config.warn);
  const fileLines = content.split('\n');
  let errors = 0;
  let warns = 0;
  for (let index = 0; index < fileLines.length; index += 1) {
    const line = fileLines[index] ?? '';
    for (const [word, replacement] of errorEntries) {
      const at = findUnquoted(line, word, config.exception);
      if (at !== -1) {
        lines.push(
          `${file}:${index + 1}: ${word} → ${replacement} [error] ${contextSnippet(line, word, at)}`,
        );
        errors += 1;
      }
    }
    for (const [word, replacement] of warnEntries) {
      const at = findUnquoted(line, word, config.exception);
      if (at !== -1) {
        lines.push(
          `${file}:${index + 1}: ${word} → ${replacement} [warn] ${contextSnippet(line, word, at)}`,
        );
        warns += 1;
      }
    }
  }
  return { errors, warns };
}

/** 指定されたファイルを走査する。 */
function scanFiles(
  root: string,
  files: readonly string[],
  config: JaCheckConfig,
  configRelPosix: string,
): { readonly lines: readonly string[]; readonly counts: ScanCounts } {
  const lines: string[] = [];
  let errors = 0;
  let warns = 0;
  for (const file of files) {
    if (isExcluded(root, config, configRelPosix, file)) {
      continue;
    }
    const abs = path.isAbsolute(file) ? file : path.join(root, file);
    let content: string;
    try {
      content = fs.readFileSync(abs, 'utf8');
    } catch {
      continue;
    }
    const counts = scanContent(file, content, config, lines);
    errors += counts.errors;
    warns += counts.warns;
  }
  return { lines, counts: { errors, warns } };
}

/**
 * 日本語の禁止語を検査する。
 * @param root 検査するルートの絶対パス
 * @param files 検査するファイルのパス（相対または絶対）
 * @returns 検査結果と表示用の出力
 */
export function runJaCheck(root: string, files: readonly string[]): JaCheckResult {
  if (files.length === 0) {
    return {
      kind: 'skipped',
      output: [
        HEADER_1,
        HEADER_2,
        'ja-check: No findings.',
        'ja-check: 0 files, error 0, warn 0.',
      ].join('\n'),
      exitCode: 0,
    };
  }
  const loaded = loadConfig(root, files.length);
  if (loaded.kind !== 'loaded') {
    return loaded;
  }
  const scan = scanFiles(root, files, loaded.config, loaded.configRelPosix);
  const lines = [HEADER_1, HEADER_2, ...scan.lines];
  if (scan.counts.errors + scan.counts.warns === 0) {
    lines.push('ja-check: No findings.');
  }
  lines.push(
    `ja-check: ${files.length} files, error ${scan.counts.errors}, warn ${scan.counts.warns}.`,
  );
  return {
    kind: 'completed',
    output: lines.join('\n'),
    exitCode: scan.counts.errors > 0 ? 1 : 0,
  };
}

/** コマンドライン引数から検査を実行する。 */
export function run(root: string, files: readonly string[]): number {
  const result = runJaCheck(root, files);
  console.log(result.output);
  if (result.kind === 'invalid-config') {
    console.error(result.error);
  }
  return result.exitCode;
}

const isMain =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  process.exit(run(process.cwd(), process.argv.slice(2)));
}
