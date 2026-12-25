/**
 * product-ready が移行時に扱うファイル名の定数と、Vitest・Mutator 設定の検証・変更案である。
 *
 * 移行用コメントで囲まれた範囲と挿入位置を目印にし、設定全体の構文解析は行わない。
 * 初期提供時から範囲内の記述が変わっている場合は、独自の記述を消さないよう拒否する。
 */

/** 移行許可ファイルのルートからの相対パス */
export const STARTER_FILE = 'starter/product-ready/.starter';

/** 移行時に書き換える Vitest 設定のファイル名 */
export const VITEST_CONFIG_FILE = 'vitest.config.ts';

/** 移行時に書き換える Mutator 設定のファイル名 */
export const MUTATOR_CONFIG_FILE = 'mutator.config.ts';

/** Vitest の開発基盤テスト定義の開始コメント */
const VITEST_TESTS_START = '// product-ready: 開発基盤テスト 開始';

/** Vitest の開発基盤テスト定義の終了コメント */
const VITEST_TESTS_END = '// product-ready: 開発基盤テスト 終了';

/** Vitest の開発基盤プロジェクト定義の開始コメント */
const VITEST_PROJECTS_START = '// product-ready: 開発基盤プロジェクト 開始';

/** Vitest の開発基盤プロジェクト定義の終了コメント */
const VITEST_PROJECTS_END = '// product-ready: 開発基盤プロジェクト 終了';

/** Mutator の除外一覧への挿入位置コメント */
const MUTATOR_INSERT = '// product-ready: 開発基盤の除外';

/** 初期提供時の開発基盤テスト定義 */
const INITIAL_TESTS = [
  '/** 開発基盤のテスト。`.pi` は独立した pi project が走らせる */',
  'const HARNESS_TESTS = [',
  "  'tooling/**/*.test.ts',",
  "  'starter/**/*.test.ts',",
  "  'issue/management/**/*.test.ts',",
  "  'issue/mutation-check/**/*.test.ts',",
  '];',
].join('\n');

/** 初期提供時の harness・pi プロジェクト定義 */
const INITIAL_PROJECTS = [
  "      { test: { name: 'harness', include: HARNESS_TESTS } },",
  "      { test: { name: 'pi', root: '.pi' } },",
].join('\n');

/** 移行時に追加する5領域の除外 glob */
const AREA_GLOBS: readonly string[] = [
  '.pi/**',
  'tooling/**',
  'starter/**',
  'issue/management/**',
  'issue/mutation-check/**',
];

/** 改行コードを判定する。CRLF を優先し、次に CR、なければ LF とする */
function newlineOf(text: string): string {
  if (text.includes('\r\n')) {
    return '\r\n';
  }
  if (text.includes('\r')) {
    return '\r';
  }
  return '\n';
}

/** 改行コードをそろえて行に分ける */
function linesOf(text: string): readonly string[] {
  return text.replace(/\r\n|\r/g, '\n').split('\n');
}

/** 前後の空白を除いた1行が指定した移行用コメントと一致するか */
function isMarker(line: string, marker: string): boolean {
  return line.trim() === marker;
}

/** 1 つだけ現れる移行用コメントの行位置を返す */
function markerIndex(lines: readonly string[], marker: string): number {
  const found: number[] = [];
  for (const [index, line] of lines.entries()) {
    if (isMarker(line, marker)) {
      found.push(index);
    }
  }
  const [index] = found;
  if (index === undefined) {
    throw new Error(`missing migration marker: ${marker}`);
  }
  if (found.length > 1) {
    throw new Error(`duplicate migration marker: ${marker}`);
  }
  return index;
}

/** Vitest 設定の1つの移行範囲の条件 */
interface VitestRangeSpec {
  readonly start: string;
  readonly end: string;
  readonly expected: string;
  readonly name: string;
}

/** 開始・終了コメントで囲まれた範囲を確かめ、行位置を返す */
function vitestRange(
  lines: readonly string[],
  spec: VitestRangeSpec,
): { readonly from: number; readonly to: number } {
  const from = markerIndex(lines, spec.start);
  const to = markerIndex(lines, spec.end);
  if (from >= to) {
    throw new Error(`invalid migration markers: ${spec.name}`);
  }
  const content = lines.slice(from + 1, to).join('\n');
  if (content !== spec.expected) {
    throw new Error(`unexpected content in migration range: ${spec.name}`);
  }
  return { from, to };
}

/**
 * Vitest 設定の移行用コメント2範囲を削除した全文を返す。
 * 範囲内の内容が初期提供時と改行コード以外で異なる場合、またはコメントが不正な場合は投げる。
 */
export function migrateVitestConfig(text: string): string {
  const newline = newlineOf(text);
  const lines = linesOf(text);
  const ranges = [
    vitestRange(lines, {
      start: VITEST_TESTS_START,
      end: VITEST_TESTS_END,
      expected: INITIAL_TESTS,
      name: '開発基盤テスト',
    }),
    vitestRange(lines, {
      start: VITEST_PROJECTS_START,
      end: VITEST_PROJECTS_END,
      expected: INITIAL_PROJECTS,
      name: '開発基盤プロジェクト',
    }),
  ];
  const remove = new Set<number>();
  for (const range of ranges) {
    for (let index = range.from; index <= range.to; index += 1) {
      remove.add(index);
    }
  }
  return lines.filter((_, index) => !remove.has(index)).join(newline);
}

/** EXCLUDED_AREAS の配列リテラルの行範囲を返す */
function excludedAreaLines(lines: readonly string[]): {
  readonly from: number;
  readonly to: number;
} {
  const starts = lines.flatMap((line, index) =>
    /^export const EXCLUDED_AREAS\b/.test(line) ? [index] : [],
  );
  const [from] = starts;
  if (from === undefined) {
    throw new Error('missing EXCLUDED_AREAS in mutator.config.ts');
  }
  if (starts.length > 1) {
    throw new Error('duplicate EXCLUDED_AREAS in mutator.config.ts');
  }
  let to = -1;
  for (let index = from + 1; index < lines.length; index += 1) {
    const line = lines[index];
    if (line !== undefined && line.trim() === '];') {
      to = index;
      break;
    }
  }
  if (to === -1) {
    throw new Error('missing end of EXCLUDED_AREAS in mutator.config.ts');
  }
  return { from, to };
}

/**
 * Mutator 設定の除外一覧にある挿入位置コメントを5領域の除外 glob に置き換えた全文を返す。
 * コメントが欠落・重複している、または EXCLUDED_AREAS の外にある場合は投げる。
 */
export function migrateMutatorConfig(text: string): string {
  const newline = newlineOf(text);
  const lines = linesOf(text);
  const marker = markerIndex(lines, MUTATOR_INSERT);
  const range = excludedAreaLines(lines);
  if (marker <= range.from || marker >= range.to) {
    throw new Error(`migration marker is not in EXCLUDED_AREAS: ${MUTATOR_INSERT}`);
  }
  const original = lines[marker];
  if (original === undefined) {
    throw new Error(`missing migration marker: ${MUTATOR_INSERT}`);
  }
  const indent = /^\s*/.exec(original)?.[0] ?? '';
  const replacement = AREA_GLOBS.map((glob) => `${indent}'${glob}',`);
  return [...lines.slice(0, marker), ...replacement, ...lines.slice(marker + 1)].join(newline);
}
