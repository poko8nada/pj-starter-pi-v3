import { describe, expect, it } from 'vitest';
import { MUTATOR_CONFIG_TEXT, VITEST_CONFIG_TEXT } from './product-ready.fixture.ts';
import { migrateMutatorConfig, migrateVitestConfig } from './settings.ts';

const VITEST_MARKERS = [
  ['テスト開始', 'product-ready: 開発基盤テスト 開始'],
  ['テスト終了', 'product-ready: 開発基盤テスト 終了'],
  ['プロジェクト開始', 'product-ready: 開発基盤プロジェクト 開始'],
  ['プロジェクト終了', 'product-ready: 開発基盤プロジェクト 終了'],
] as const;

const MUTATOR_MARKER = 'product-ready: 開発基盤の除外';
const MUTATOR_MARKER_LINE = '  // product-ready: 開発基盤の除外';

const AREA_GLOBS = [
  '.pi/**',
  'tooling/**',
  'starter/**',
  'issue/management/**',
  'issue/mutation-check/**',
] as const;

/** 指定した文字列を含む行をすべて除いた本文を返す */
function withoutLine(text: string, fragment: string): string {
  return text
    .split('\n')
    .filter((line) => !line.includes(fragment))
    .join('\n');
}

/** 指定した文字列を含む行の直後に同じ行を追加した本文を返す */
function duplicateLine(text: string, fragment: string): string {
  const out: string[] = [];
  for (const line of text.split('\n')) {
    out.push(line);
    if (line.includes(fragment)) {
      out.push(line);
    }
  }
  return out.join('\n');
}

/** 指定した2つの文字列を含む行を入れ替えた本文を返す */
function swapLines(text: string, first: string, second: string): string {
  const lines = text.split('\n');
  const firstAt = lines.findIndex((line) => line.includes(first));
  const secondAt = lines.findIndex((line) => line.includes(second));
  const firstLine = lines[firstAt];
  const secondLine = lines[secondAt];
  if (firstAt === -1 || secondAt === -1 || firstLine === undefined || secondLine === undefined) {
    throw new Error('test setup failed: lines not found');
  }
  lines[firstAt] = secondLine;
  lines[secondAt] = firstLine;
  return lines.join('\n');
}

/** 改行コードに指定した文字列だけを使っていることを確かめる */
function expectOnlyNewline(text: string, newline: string): void {
  const stripped = text.replaceAll(newline, '');
  expect(stripped).not.toMatch(/[\r\n]/);
}

describe('migrateVitestConfig', () => {
  it('2つの移行範囲がある → 範囲外の利用者設定を保って両範囲だけを除く', () => {
    const custom = VITEST_CONFIG_TEXT.replace(
      "const verbose = process.env.TEST_VERBOSE === '1';",
      "const verbose = process.env.TEST_VERBOSE === '1';\nconst custom = true;",
    );
    const result = migrateVitestConfig(custom);

    expect(result).toContain('const custom = true;');
    expect(result).toContain("name: 'root'");
    expect(result).toContain('exclude: [...configDefaults.exclude, ...HARNESS_EXCLUDES],');
    expect(result).toContain('restoreMocks: true');
    for (const [, marker] of VITEST_MARKERS) {
      expect(result).not.toContain(marker);
    }
    expect(result).not.toContain('HARNESS_TESTS');
    expect(result).not.toContain("name: 'harness'");
    expect(result).not.toContain("name: 'pi'");
    expect(result).not.toContain('\r');
  });

  it.each([
    ['LF', '\n'],
    ['CRLF', '\r\n'],
  ])('改行コードが%sの設定 → 2範囲を除き同じ改行コードを保つ', (_name, newline) => {
    const input = VITEST_CONFIG_TEXT.replaceAll('\n', newline);
    const result = migrateVitestConfig(input);

    expectOnlyNewline(result, newline);
    expect(result).toContain(`const verbose = process.env.TEST_VERBOSE === '1';${newline}`);
    expect(result).toContain(`    passWithNoTests: true,${newline}`);
    expect(result).toContain("    name: 'root',");
    expect(result).not.toContain('HARNESS_TESTS');
  });

  it.each(VITEST_MARKERS)('%sコメントが欠けている → 範囲を確定せず拒否する', (_name, marker) => {
    expect(() => migrateVitestConfig(withoutLine(VITEST_CONFIG_TEXT, marker))).toThrow(
      /missing migration marker/,
    );
  });

  it.each(VITEST_MARKERS)(
    '%sコメントが重複している → 位置を一意に決められず拒否する',
    (_name, marker) => {
      expect(() => migrateVitestConfig(duplicateLine(VITEST_CONFIG_TEXT, marker))).toThrow(
        /duplicate migration marker/,
      );
    },
  );

  it.each([
    ['テスト範囲', VITEST_MARKERS[0][1], VITEST_MARKERS[1][1]],
    ['プロジェクト範囲', VITEST_MARKERS[2][1], VITEST_MARKERS[3][1]],
  ])('%sの開始と終了が逆順になっている → 範囲を確定せず拒否する', (_name, start, end) => {
    expect(() => migrateVitestConfig(swapLines(VITEST_CONFIG_TEXT, start, end))).toThrow(
      /invalid migration markers/,
    );
  });

  it.each([
    [
      '開発基盤テスト',
      (text: string) =>
        text.replace(
          "  'tooling/**/*.test.ts',",
          "  'tooling/**/*.test.ts',\n  'custom/**/*.test.ts',",
        ),
    ],
    [
      '開発基盤プロジェクト',
      (text: string) =>
        text.replace(
          "      { test: { name: 'pi', root: '.pi' } },",
          "      { test: { name: 'pi', root: '.pi' } },\n      { test: { name: 'extra' } },",
        ),
    ],
  ])('範囲内の%sの内容が初期提供時と異なる → 範囲名を示して拒否する', (range, change) => {
    expect(() => migrateVitestConfig(change(VITEST_CONFIG_TEXT))).toThrow(
      new RegExp(`unexpected content in migration range: ${range}`),
    );
  });
});

describe('migrateMutatorConfig', () => {
  it('除外一覧に挿入位置コメントがある → 5領域の除外に置き換え、既存の除外と周囲の設定を保つ', () => {
    const custom = MUTATOR_CONFIG_TEXT.replace(
      "  ...withPi(['**/node_modules/**', '**/dist/**']),\n  // product-ready: 開発基盤の除外",
      "  ...withPi(['**/node_modules/**', '**/dist/**']),\n  'custom-area/**',\n  // product-ready: 開発基盤の除外",
    );
    const result = migrateMutatorConfig(custom);

    expect(result).not.toContain(MUTATOR_MARKER);
    for (const glob of AREA_GLOBS) {
      expect(result).toContain(`  '${glob}',`);
    }
    expect(result).toContain("  ...withPi(['**/node_modules/**', '**/dist/**']),");
    expect(result).toContain("  'custom-area/**',");
    expect(result).toContain(
      '/** 変異だけを外す glob。テスト・Fixture は再評価専用として別に扱う。 */',
    );
    expect(result).toContain("  '**/*.{test,spec}.*',");
    expect(result).toContain("  '**/*.fixture.*',");
  });

  it.each([
    ['LF', '\n'],
    ['CRLF', '\r\n'],
  ])('改行コードが%sの設定 → 5領域の除外に置き換え、同じ改行コードを保つ', (_name, newline) => {
    const input = MUTATOR_CONFIG_TEXT.replaceAll('\n', newline);
    const result = migrateMutatorConfig(input);

    expectOnlyNewline(result, newline);
    expect(result).not.toContain(MUTATOR_MARKER);
    for (const glob of AREA_GLOBS) {
      expect(result).toContain(`  '${glob}',`);
    }
  });

  it('挿入位置コメントが欠けている → 位置を確定せず拒否する', () => {
    expect(() => migrateMutatorConfig(withoutLine(MUTATOR_CONFIG_TEXT, MUTATOR_MARKER))).toThrow(
      /missing migration marker/,
    );
  });

  it('挿入位置コメントが重複している → 位置を一意に決められず拒否する', () => {
    expect(() => migrateMutatorConfig(duplicateLine(MUTATOR_CONFIG_TEXT, MUTATOR_MARKER))).toThrow(
      /duplicate migration marker/,
    );
  });

  it.each([
    [
      '配列の後',
      (text: string) =>
        text
          .replace(`${MUTATOR_MARKER_LINE}\n`, '')
          .replace('];\n\n/** 変異だけを外す', `];\n${MUTATOR_MARKER_LINE}\n\n/** 変異だけを外す`),
    ],
    [
      '配列の前',
      (text: string) =>
        text
          .replace(`${MUTATOR_MARKER_LINE}\n`, '')
          .replace(
            'export const EXCLUDED_AREAS: readonly string[] = [',
            `${MUTATOR_MARKER_LINE}\nexport const EXCLUDED_AREAS: readonly string[] = [`,
          ),
    ],
  ])('挿入位置コメントが EXCLUDED_AREAS の%sにある → 除外一覧の外として拒否する', (_name, move) => {
    expect(() => migrateMutatorConfig(move(MUTATOR_CONFIG_TEXT))).toThrow(/not in EXCLUDED_AREAS/);
  });
});
