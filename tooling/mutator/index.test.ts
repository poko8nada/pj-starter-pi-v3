import { describe, expect, it } from 'vitest';
import { classifyFile, interpretCheckResult, verifyReport } from './index.ts';

function gap(file: string, key: string): Readonly<Record<string, unknown>> {
  return {
    key,
    file,
    line: 2,
    column: 3,
    coveredByCount: 1,
    gap: 'notInfected',
    original: 'n >= 2',
    replacement: 'n > 2',
    scope: { id: 'ok', startLine: 1, endLine: 3, source: 'function ok(n) { return n >= 2; }' },
    coveredBy: ['src/a.test.ts#boundary'],
    childProcess: true,
  };
}

function raw(
  gaps: readonly unknown[],
  warnings: readonly unknown[] = [],
  fields: Record<string, unknown> = {},
): string {
  return JSON.stringify({
    version: 1,
    scope: 'diff',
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
  it('(happy) app/main.ts がincludeに一致し、除外に該当しない → 変異の対象になる', () => {
    expect(classifyFile('app/main.ts')).toBe('mutation');
    expect(classifyFile('contest/helper.ts')).toBe('mutation');
  });

  it('(happy) 検査範囲内のModule直下やtest-supportに専用の補助ファイルがある → いずれのFixtureも変異を加えず再評価だけを行う対象になる', () => {
    for (const file of [
      'src/a.test.ts',
      'src/b.spec.ts',
      'src/c.fixture.ts',
      '.pi/extensions/assistant/child-process.fixture.ts',
      '.pi/test-support/settings.fixture.ts',
      'tooling/checks/suppression-check/checks.fixture.ts',
      'tooling/test-support/file-tree.fixture.ts',
    ]) {
      expect(classifyFile(file)).toBe('reevaluation');
    }
  });

  it('(happy) test配下にFixture名ではない補助コードがある → 従来どおり補助コード自体には変異を加えない', () => {
    expect(classifyFile('test/helper.ts')).toBe('reevaluation');
  });

  it('(happy) ルートと.pi配下のdist・node_modulesにテストやFixtureがある → 除外領域のファイルは再評価にも含まれない', () => {
    for (const file of [
      'dist/a.test.ts',
      '.pi/dist/a.test.ts',
      'node_modules/pkg/a.fixture.ts',
      '.pi/node_modules/pkg/b.test.ts',
    ]) {
      expect(classifyFile(file)).toBe('outside');
    }
  });

  it('(happy) 領域除外に該当しない通常の型宣言や設定ファイルがあり、テスト・Fixtureには該当しない → 変異にも再評価にも使わない対象外の分類になる', () => {
    expect(classifyFile('types/a.d.ts')).toBe('outside');
    expect(classifyFile('vite.config.ts')).toBe('outside');
  });

  it('(happy) 移行前の5領域にある実装を判定する → 変異の対象になる', () => {
    for (const file of [
      '.pi/extensions/example/index.ts',
      'tooling/git/index.ts',
      'starter/sync/index.ts',
      'issue/management/index.ts',
      'issue/mutation-check/index.ts',
    ]) {
      expect(classifyFile(file)).toBe('mutation');
    }
  });
});

describe('verifyReport', () => {
  it('(happy) バージョン1の有効なレポート → 検証済みの結果として返す', () => {
    const report = verifyReport(raw([gap('src/a.ts', 'k1')]));
    expect(report).toMatchObject({
      version: 1,
      score: 0,
      counts: { Survived: 1 },
      comparison: 'unavailable',
      gaps: [{ key: 'k1', file: 'src/a.ts', line: 2 }],
    });
    expect(verifyReport(raw([], [], { score: 1 })).score).toBe(1);
  });

  it('(error) 壊れたJSON → 検証エラーにする', () => {
    expect(() => verifyReport('{')).toThrow('invalid mutator agent report');
  });

  it.each([
    ['未知のバージョン', { version: 2 }],
    ['負のスコア', { score: -0.01 }],
    ['上限を超えるスコア', { score: 1.01 }],
    ['数値でないスコア', { score: '0' }],
    ['文字列の件数表', { counts: '' }],
    ['配列の件数表', { counts: [] }],
    ['負の件数', { counts: { Killed: -1 } }],
    ['小数の件数', { counts: { Killed: 1.5 } }],
    ['ファイルのない変異', { gaps: [{ ...gap('a.ts', 'k'), file: undefined }] }],
    ['キーのない変異', { gaps: [{ ...gap('a.ts', 'k'), key: undefined }] }],
    ['行番号のない変異', { gaps: [{ ...gap('a.ts', 'k'), line: undefined }] }],
    ['0 始まりの行番号', { gaps: [{ ...gap('a.ts', 'k'), line: 0 }] }],
    ['0 始まりの列番号', { gaps: [{ ...gap('a.ts', 'k'), column: 0 }] }],
    ['負のテスト件数', { gaps: [{ ...gap('a.ts', 'k'), coveredByCount: -1 }] }],
    ['変異後のコードの欠落', { gaps: [{ ...gap('a.ts', 'k'), replacement: undefined }] }],
    ['判定できない子プロセスの印', { gaps: [{ ...gap('a.ts', 'k'), childProcess: 'true' }] }],
    ['種類のない検査所見', { findings: [{ key: 'k' }] }],
    ['原因のない変異', { gaps: [{ ...gap('a.ts', 'k'), gap: undefined }] }],
    ['種類のない警告', { warnings: [{ message: 'skipped' }] }],
    ['詳細のない警告', { warnings: [{ kind: 'skippedTest' }] }],
    ['空の警告要素', { warnings: [null] }],
    ['変異前のコードの欠落', { gaps: [{ ...gap('a.ts', 'k'), original: undefined }] }],
    ['判定できない重要度', { gaps: [{ ...gap('a.ts', 'k'), critical: 'true' }] }],
    ['不明な簡素化の種類', { gaps: [{ ...gap('a.ts', 'k'), simplify: 'unknown' }] }],
    ['不明な比較状態', { comparison: 'other' }],
    ['変異を特定できない検出能力の低下', { findings: [{ kind: 'detectionRegression' }] }],
  ] as const)('(error) %s → 結果として扱わない', (_name, fields) => {
    expect(() => verifyReport(raw([], [], fields))).toThrow('invalid mutator agent report');
  });
});

describe('interpretCheckResult', () => {
  it('(error) 品質基準未達を示す終了コード2に有効なレポートが伴わない → 呼び出し元に評価可能な結果を渡さない', () => {
    const outcome = interpretCheckResult(2, '{"version":1}');
    expect(outcome.kind).toBe('failed');
    expect(outcome).not.toHaveProperty('report');
  });

  it('(error) 品質基準未達以外の終了コード → 終了コードを保持して失敗にする', () => {
    expect(interpretCheckResult(4, '')).toEqual({
      kind: 'failed',
      exitCode: 4,
      reason: 'mutator exited with 4',
    });
  });
});
