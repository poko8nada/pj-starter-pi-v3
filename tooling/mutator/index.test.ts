/**
 * 変異対象の分類と Mutator のレポート検証を試す。
 *
 * 設定に従ったファイルの分類と、レポートの必須項目・任意項目・型の境界を確認する。
 */

import { describe, expect, it } from 'vitest';
import { classifyFile, verifyReport } from './index.ts';

/**
 * 候補の 1 件を作る。
 * @param file ファイル
 * @param key 変異の Key
 * @param parts 差し替える項目
 * @returns 候補
 */
function gap(
  file: string,
  key: string,
  parts: Readonly<Record<string, unknown>> = {},
): Readonly<Record<string, unknown>> {
  return {
    key,
    file,
    line: 2,
    column: 3,
    coveredByCount: 1,
    gap: 'notInfected',
    original: 'n >= 2',
    replacement: 'n > 2',
    ...parts,
  };
}

/**
 * レポートの JSON を作る。
 * @param gaps 候補
 * @param warnings 警告
 * @param fields 差し替える項目
 * @returns JSON 文字列
 */
function raw(
  gaps: readonly unknown[] = [],
  warnings: readonly unknown[] = [],
  fields: Record<string, unknown> = {},
): string {
  return JSON.stringify({
    version: 1,
    comparison: 'unavailable',
    findings: [],
    score: gaps.length ? 0 : null,
    counts: gaps.length ? { Survived: gaps.length } : {},
    gaps,
    warnings,
    ...fields,
  });
}

describe('classifyFile', () => {
  it('include に一致し除外にもテストにも該当しない実装 → 変異の対象にする', () => {
    for (const file of [
      'app/main.ts',
      'contest/helper.ts',
      'src/tests/helper.ts',
      'src/test.ts',
      'src/a.testing.ts',
      '.pi/extensions/example/index.ts',
      'issue/mutation-check/index.ts',
    ]) {
      expect(classifyFile(file)).toBe('mutation');
    }
  });

  it('テスト・fixture の名前やテスト用ディレクトリ → 再評価だけにする', () => {
    for (const file of [
      'src/a.test.ts',
      'src/b.spec.ts',
      'src/c.fixture.ts',
      'src/__tests__/helper.ts',
      'test/helper.ts',
      '.pi/extensions/assistant/child-process.fixture.ts',
      '.pi/test-support/settings.fixture.ts',
      'tooling/checks/suppression-check/checks.fixture.ts',
      'tooling/test-support/file-tree.fixture.ts',
    ]) {
      expect(classifyFile(file)).toBe('reevaluation');
    }
  });

  it('除外領域のテスト・fixture → 再評価に含めず対象外にする', () => {
    for (const file of [
      'dist/a.test.ts',
      '.pi/dist/a.test.ts',
      'node_modules/pkg/a.fixture.ts',
      '.pi/node_modules/pkg/b.test.ts',
    ]) {
      expect(classifyFile(file)).toBe('outside');
    }
  });

  it('include 外のファイルや変異専用の除外 → 対象外にする', () => {
    expect(classifyFile('types/a.d.ts')).toBe('outside');
    expect(classifyFile('vite.config.ts')).toBe('outside');
    expect(classifyFile('src/style.css')).toBe('outside');
  });
});

describe('verifyReport', () => {
  it('必須項目と任意項目が揃ったレポート → 検証済みの結果として返す', () => {
    const report = verifyReport(
      raw(
        [
          gap('src/a.ts', 'k1', {
            simplify: 'condition',
            childProcess: true,
            critical: true,
          }),
        ],
        [{ kind: 'skippedTest', message: 'skipped' }],
        {
          comparison: 'available',
          findings: [{ kind: 'detectionRegression', key: 'k1' }],
          score: 0.5,
          counts: { Survived: 1, Killed: 2 },
        },
      ),
    );

    expect(report).toMatchObject({
      version: 1,
      score: 0.5,
      counts: { Survived: 1, Killed: 2 },
      comparison: 'available',
      findings: [{ kind: 'detectionRegression', key: 'k1' }],
      gaps: [
        {
          key: 'k1',
          file: 'src/a.ts',
          line: 2,
          simplify: 'condition',
          childProcess: true,
          critical: true,
        },
      ],
      warnings: [{ kind: 'skippedTest', message: 'skipped' }],
    });
  });

  it('任意項目を省いたレポート → 有効として受け入れる', () => {
    const report = verifyReport(
      raw(
        [
          {
            key: 'k1',
            file: 'src/a.ts',
            line: 1,
            column: 1,
            gap: 'notDetected',
            original: 'a',
            replacement: 'b',
            coveredByCount: 0,
          },
        ],
        [],
        { findings: [{ kind: 'testNotMeasured' }], score: 1 },
      ),
    );

    expect(report.score).toBe(1);
    expect(report.gaps).toHaveLength(1);
  });

  it.each([0, 1, null])('スコアが %s → 有効として受け入れる', (score) => {
    expect(verifyReport(raw([], [], { score })).score).toBe(score);
  });

  it.each([
    { name: 'JSON が配列', body: () => '[]' },
    { name: 'JSON が null', body: () => 'null' },
    { name: '未知のバージョン', body: () => raw([], [], { version: 2 }) },
    { name: '負のスコア', body: () => raw([], [], { score: -0.01 }) },
    { name: '1 を超えるスコア', body: () => raw([], [], { score: 1.01 }) },
    { name: '数値でないスコア', body: () => raw([], [], { score: '0' }) },
    { name: '文字列の件数表', body: () => raw([], [], { counts: '' }) },
    { name: '配列の件数表', body: () => raw([], [], { counts: [] }) },
    { name: '負の件数', body: () => raw([], [], { counts: { Killed: -1 } }) },
    { name: '小数の件数', body: () => raw([], [], { counts: { Killed: 1.5 } }) },
    { name: '数値でない件数', body: () => raw([], [], { counts: { Killed: '1' } }) },
    { name: '配列でない候補', body: () => raw([], [], { gaps: {} }) },
    { name: 'オブジェクトでない候補', body: () => raw([null]) },
    { name: 'キーのない候補', body: () => raw([gap('src/a.ts', 'k1', { key: undefined })]) },
    { name: '数値のキー', body: () => raw([gap('src/a.ts', 'k1', { key: 1 })]) },
    { name: 'ファイルのない候補', body: () => raw([gap('src/a.ts', 'k1', { file: undefined })]) },
    { name: '文字列でないファイル', body: () => raw([gap('src/a.ts', 'k1', { file: 1 })]) },
    { name: '行番号のない候補', body: () => raw([gap('src/a.ts', 'k1', { line: undefined })]) },
    { name: '0 の行番号', body: () => raw([gap('src/a.ts', 'k1', { line: 0 })]) },
    { name: '小数の行番号', body: () => raw([gap('src/a.ts', 'k1', { line: 1.5 })]) },
    { name: '列番号のない候補', body: () => raw([gap('src/a.ts', 'k1', { column: undefined })]) },
    { name: '0 の列番号', body: () => raw([gap('src/a.ts', 'k1', { column: 0 })]) },
    { name: '負のテスト件数', body: () => raw([gap('src/a.ts', 'k1', { coveredByCount: -1 })]) },
    { name: '小数のテスト件数', body: () => raw([gap('src/a.ts', 'k1', { coveredByCount: 0.5 })]) },
    {
      name: '変異前のコードの欠落',
      body: () => raw([gap('src/a.ts', 'k1', { original: undefined })]),
    },
    {
      name: '変異後のコードの欠落',
      body: () => raw([gap('src/a.ts', 'k1', { replacement: undefined })]),
    },
    { name: '原因のない変異', body: () => raw([gap('src/a.ts', 'k1', { gap: undefined })]) },
    {
      name: '不明な簡素化の種類',
      body: () => raw([gap('src/a.ts', 'k1', { simplify: 'unknown' })]),
    },
    {
      name: '文字列でない子プロセスの印',
      body: () => raw([gap('src/a.ts', 'k1', { childProcess: 'true' })]),
    },
    {
      name: '文字列でない重要度',
      body: () => raw([gap('src/a.ts', 'k1', { critical: 'true' })]),
    },
    { name: '配列でない警告', body: () => raw([], [], { warnings: 'x' }) },
    { name: '種類のない警告', body: () => raw([], [{ message: 'skipped' }]) },
    { name: '詳細のない警告', body: () => raw([], [{ kind: 'skippedTest' }]) },
    { name: '空の警告要素', body: () => raw([], [null]) },
    { name: '配列でない所見', body: () => raw([], [], { findings: {} }) },
    { name: '種類のない所見', body: () => raw([], [], { findings: [{ key: 'k' }] }) },
    { name: '数値の所見の種類', body: () => raw([], [], { findings: [{ kind: 1 }] }) },
    {
      name: '変異を特定できない検出能力の低下',
      body: () => raw([], [], { findings: [{ kind: 'detectionRegression' }] }),
    },
    {
      name: '数値の検出低下のキー',
      body: () => raw([], [], { findings: [{ kind: 'detectionRegression', key: 1 }] }),
    },
    { name: '不明な比較状態', body: () => raw([], [], { comparison: 'other' }) },
    { name: '比較状態の欠落', body: () => raw([], [], { comparison: undefined }) },
  ])('$name → 無効として拒否する', ({ body }) => {
    expect(() => verifyReport(body())).toThrow('invalid mutator agent report');
  });
});
