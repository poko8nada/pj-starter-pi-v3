import { describe, expect, it } from 'vitest';
import { MUTATOR_CONFIG_TEXT, VITEST_CONFIG_TEXT } from './product-ready.fixture.ts';
import { migrateMutatorConfig, migrateVitestConfig } from './settings.ts';

const TEST_START = 'product-ready: 開発基盤テスト 開始';
const TEST_END = 'product-ready: 開発基盤テスト 終了';
const PROJECT_START = 'product-ready: 開発基盤プロジェクト 開始';
const PROJECT_END = 'product-ready: 開発基盤プロジェクト 終了';
const MUTATOR_MARKER = 'product-ready: 開発基盤の除外';
const MUTATOR_MARKER_LINE = '  // product-ready: 開発基盤の除外';

const AREA_GLOBS = [
  '.pi/**',
  'tooling/**',
  'starter/**',
  'issue/management/**',
  'issue/mutation-check/**',
];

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

/** Mutator の挿入位置コメントを変異専用の除外一覧へ移した本文を返す */
function moveMutatorMarker(text: string): string {
  const lines = text.split('\n');
  const markerAt = lines.findIndex((line) => line.includes(MUTATOR_MARKER));
  const markerLine = lines[markerAt];
  if (markerAt === -1 || markerLine === undefined) {
    throw new Error('test setup failed: marker not found');
  }
  lines.splice(markerAt, 1);
  const closeAt = lines.findIndex((line) => line.trim() === ']);');
  if (closeAt === -1) {
    throw new Error('test setup failed: MUTATION_EXCLUDES end not found');
  }
  lines.splice(closeAt, 0, markerLine);
  return lines.join('\n');
}

describe('migrateVitestConfig', () => {
  it('(happy) 移行用コメントで囲まれた2範囲がある → 両範囲を除き、rootの除外と共通設定を保つ', () => {
    const result = migrateVitestConfig(VITEST_CONFIG_TEXT);

    expect(result).not.toContain('HARNESS_TESTS');
    expect(result).not.toContain("name: 'harness'");
    expect(result).not.toContain("name: 'pi'");
    expect(result).not.toContain(TEST_START);
    expect(result).not.toContain(TEST_END);
    expect(result).not.toContain(PROJECT_START);
    expect(result).not.toContain(PROJECT_END);
    expect(result).toContain('\n');
    expect(result).not.toContain('\r');
    expect(result).toContain("name: 'root'");
    expect(result).toContain('...configDefaults.exclude, ...HARNESS_EXCLUDES');
    expect(result).toContain('restoreMocks: true');
    expect(result).toContain("'tooling/**',");
  });

  it.each([
    ['CRLF', '\r\n'],
    ['CR', '\r'],
  ])('(boundary) 削除範囲の改行コードだけが%sに変わる → 移行できる', (_name, newline) => {
    const converted = VITEST_CONFIG_TEXT.replace(/\n/g, newline);
    const result = migrateVitestConfig(converted);

    expect(result).toContain(newline);
    const stripped = result.replaceAll(newline, '');
    expect(stripped).not.toContain('\n');
    expect(stripped).not.toContain('\r');
    expect(result).not.toContain('HARNESS_TESTS');
    expect(result).toContain("name: 'root'");
  });

  it.each([
    ['開始コメント', TEST_START],
    ['終了コメント', TEST_END],
  ])('(error) Vitestの%sが欠けている → 対象を推測せず拒否する', (_name, marker) => {
    const broken = withoutLine(VITEST_CONFIG_TEXT, marker);
    expect(() => migrateVitestConfig(broken)).toThrow(/missing migration marker/);
  });

  it.each([
    ['開始コメント', TEST_START],
    ['終了コメント', PROJECT_END],
  ])(
    '(error) Vitestの%sが重複している → 変更位置を一意に決められないため拒否する',
    (_name, marker) => {
      const broken = duplicateLine(VITEST_CONFIG_TEXT, marker);
      expect(() => migrateVitestConfig(broken)).toThrow(/duplicate migration marker/);
    },
  );

  it('(error) 開始と終了の順序が逆になっている → 範囲を確定せず拒否する', () => {
    const broken = swapLines(VITEST_CONFIG_TEXT, TEST_START, TEST_END);
    expect(() => migrateVitestConfig(broken)).toThrow(/invalid migration markers/);
  });

  it('(error) プロジェクト定義の開始と終了の順序が逆になっている → 範囲を確定せず拒否する', () => {
    const broken = swapLines(VITEST_CONFIG_TEXT, PROJECT_START, PROJECT_END);
    expect(() => migrateVitestConfig(broken)).toThrow(/invalid migration markers/);
  });

  it.each([
    [
      '独自のテスト対象を追加する',
      (text: string) =>
        text.replace(
          "  'tooling/**/*.test.ts',",
          "  'tooling/**/*.test.ts',\n  'custom/**/*.test.ts',",
        ),
    ],
    [
      '空白を変える',
      (text: string) => text.replace("  'tooling/**/*.test.ts',", "    'tooling/**/*.test.ts',"),
    ],
  ])('(error) 削除範囲内で%s → 独自の記述を消す変更案を作らない', (_name, change) => {
    const broken = change(VITEST_CONFIG_TEXT);
    expect(() => migrateVitestConfig(broken)).toThrow(
      /unexpected content in migration range: 開発基盤テスト/,
    );
  });

  it('(error) プロジェクト定義範囲の内容が初期提供時と異なる → 範囲名を示して拒否する', () => {
    const broken = VITEST_CONFIG_TEXT.replace(
      "      { test: { name: 'pi', root: '.pi' } },",
      "      { test: { name: 'pi', root: '.pi' } },\n      { test: { name: 'extra' } },",
    );
    expect(() => migrateVitestConfig(broken)).toThrow(
      /unexpected content in migration range: 開発基盤プロジェクト/,
    );
  });
});

describe('migrateMutatorConfig', () => {
  it('(happy) 除外一覧に挿入位置コメントがある → 5領域の除外に置き換え、独自の除外とコメントを保つ', () => {
    const custom = MUTATOR_CONFIG_TEXT.replace(
      "  '**/*.config.*',",
      "  '**/*.config.*',\n  'custom/**',",
    );
    const result = migrateMutatorConfig(custom);

    expect(result).not.toContain(MUTATOR_MARKER);
    for (const glob of AREA_GLOBS) {
      expect(result).toContain(`  '${glob}',`);
    }
    expect(result).toContain("  'custom/**',");
    expect(result).toContain("  '**/*.config.*',");
    expect(result).toContain("  ...withPi(['**/node_modules/**', '**/dist/**']),");
    expect(result).toContain(
      '/** 変異だけを外す glob。テスト・Fixture は再評価専用として別に扱う。 */',
    );
  });

  it('(boundary) Mutator設定の改行コードがCRLFに変わる → 移行できる', () => {
    const converted = MUTATOR_CONFIG_TEXT.replace(/\n/g, '\r\n');
    const result = migrateMutatorConfig(converted);

    expect(result).not.toContain(MUTATOR_MARKER);
    expect(result).toContain("  'issue/mutation-check/**',");
  });

  it('(error) 挿入位置コメントが欠けている → 対象を推測せず拒否する', () => {
    const broken = withoutLine(MUTATOR_CONFIG_TEXT, MUTATOR_MARKER);
    expect(() => migrateMutatorConfig(broken)).toThrow(/missing migration marker/);
  });

  it('(error) 挿入位置コメントが重複している → 変更位置を一意に決められないため拒否する', () => {
    const broken = duplicateLine(MUTATOR_CONFIG_TEXT, MUTATOR_MARKER);
    expect(() => migrateMutatorConfig(broken)).toThrow(/duplicate migration marker/);
  });

  it('(error) 挿入位置コメントが変異専用の除外一覧へ移っている → 変更を拒否する', () => {
    const broken = moveMutatorMarker(MUTATOR_CONFIG_TEXT);
    expect(() => migrateMutatorConfig(broken)).toThrow(/not in EXCLUDED_AREAS/);
  });

  it('(error) EXCLUDED_AREASの宣言がない → 除外一覧を特定できないため拒否する', () => {
    const broken = MUTATOR_CONFIG_TEXT.replace(
      'export const EXCLUDED_AREAS',
      'export const OTHER_AREAS',
    );
    expect(() => migrateMutatorConfig(broken)).toThrow(/missing EXCLUDED_AREAS/);
  });

  it('(error) EXCLUDED_AREASの宣言が重複している → 変更位置を一意に決められないため拒否する', () => {
    const broken = MUTATOR_CONFIG_TEXT.replace(
      'export const EXCLUDED_AREAS: readonly string[] = [',
      'export const EXCLUDED_AREAS: readonly string[] = [];\nexport const EXCLUDED_AREAS: readonly string[] = [',
    );
    expect(() => migrateMutatorConfig(broken)).toThrow(/duplicate EXCLUDED_AREAS/);
  });

  it('(error) EXCLUDED_AREASの終了行がない → 除外一覧の終わりを確定できないため拒否する', () => {
    const broken = MUTATOR_CONFIG_TEXT.replace(`${MUTATOR_MARKER_LINE}\n];`, MUTATOR_MARKER_LINE);
    expect(() => migrateMutatorConfig(broken)).toThrow(/missing end of EXCLUDED_AREAS/);
  });

  it('(boundary) EXCLUDED_AREASの終了行がインデントされている → 終了行として扱える', () => {
    const indented = MUTATOR_CONFIG_TEXT.replace(
      `${MUTATOR_MARKER_LINE}\n];`,
      `${MUTATOR_MARKER_LINE}\n  ];`,
    );
    const result = migrateMutatorConfig(indented);
    expect(result).toContain("  'issue/mutation-check/**',");
  });

  it('(happy) 直前の別配列が終わっていても → EXCLUDED_AREASの終了行を正しく使う', () => {
    const prior = MUTATOR_CONFIG_TEXT.replace(
      'export const EXCLUDED_AREAS: readonly string[] = [',
      "const PRIOR_AREAS = [\n  'prior',\n];\nexport const EXCLUDED_AREAS: readonly string[] = [",
    );
    const result = migrateMutatorConfig(prior);
    expect(result).toContain("  'issue/mutation-check/**',");
  });

  it('(error) 挿入位置コメントが配列の直後にある → 除外一覧の外として拒否する', () => {
    const moved = MUTATOR_CONFIG_TEXT.replace(`${MUTATOR_MARKER_LINE}\n`, '').replace(
      '];\n\n/** 変異だけを外す',
      `];\n${MUTATOR_MARKER_LINE}\n\n/** 変異だけを外す`,
    );
    expect(() => migrateMutatorConfig(moved)).toThrow(/not in EXCLUDED_AREAS/);
  });

  it('(error) 挿入位置コメントがEXCLUDED_AREASより前にある → 除外一覧の外として拒否する', () => {
    const moved = MUTATOR_CONFIG_TEXT.replace(`${MUTATOR_MARKER_LINE}\n`, '').replace(
      'export const EXCLUDED_AREAS: readonly string[] = [',
      `${MUTATOR_MARKER_LINE}\nexport const EXCLUDED_AREAS: readonly string[] = [`,
    );
    expect(() => migrateMutatorConfig(moved)).toThrow(/not in EXCLUDED_AREAS/);
  });
});
