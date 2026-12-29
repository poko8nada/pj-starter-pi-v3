/**
 * `assessment/index.ts` の候補表を試す。
 *
 * 候補の並び、ID、省略する列、表を崩さないためのコードの扱いを見る。
 */

import { describe, expect, it } from 'vitest';
import { verifyReport } from '../../../tooling/mutator/index.ts';
import { candidatesTable, extractReport } from './index.ts';

/**
 * 候補の 1 件を作る。
 * @param key 変異の Key
 * @param parts 差し替える項目
 * @returns 候補
 */
function gap(
  key: string,
  parts: Readonly<Record<string, unknown>> = {},
): Readonly<Record<string, unknown>> {
  return {
    key,
    file: 'src/a.ts',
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
 * 変異をすべて変更行に重ねたレポートを作る。
 * @param gaps 候補にする変異
 * @returns 集計済みのレポート
 */
function report(...gaps: readonly Readonly<Record<string, unknown>>[]) {
  const changes = new Map<string, { first: number; last: number }[]>();
  for (const item of gaps) {
    const file = String(item.file);
    const line = Number(item.line);
    changes.set(file, [...(changes.get(file) ?? []), { first: line, last: line }]);
  }
  const raw = JSON.stringify({
    version: 1,
    scope: 'diff',
    comparison: 'unavailable',
    findings: [],
    score: 0,
    counts: { Survived: gaps.length },
    gaps,
    warnings: [],
  });
  return extractReport(verifyReport(raw), changes);
}

/**
 * 表のデータ行を、逃がした縦棒で分けずにセルへ分ける。
 * @param table 候補表
 * @returns 行ごとのセル
 */
function rows(table: string): readonly (readonly string[])[] {
  return table
    .split('\n')
    .slice(2)
    .map((line) =>
      line
        .slice(1, -1)
        .split(/(?<!\\)\|/)
        .map((cell) => cell.trim()),
    );
}

describe('candidatesTable', () => {
  it('候補がない → 見出しと区切りだけの表になる', () => {
    expect(candidatesTable(report()).split('\n')).toEqual([
      '| ID | File | Line | Key | Reason | Mutation | Gap | Simplify | Cov |',
      '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ]);
  });

  it('ファイル・行・抽出理由でまとめた候補 → 候補 ID と省略した列で 1 変異 1 行になる', () => {
    const table = candidatesTable(
      report(
        gap('k1'),
        gap('k2', { coveredByCount: 3, childProcess: true, simplify: 'condition' }),
        gap('k3', { critical: true, original: '2', replacement: '3' }),
        gap('k4', { file: 'src/b.ts', line: 5 }),
      ),
    );
    expect(rows(table)).toEqual([
      ['01a', 'src/a.ts', '2', 'k1', 'changed', '`n >= 2` → `n > 2`', 'notInfected', '-', '1'],
      [
        '01b',
        '',
        '',
        'k2',
        '',
        '`n >= 2` → `n > 2`',
        'notInfected',
        'condition',
        '3 (childProcess)',
      ],
      ['02a', '', '2', 'k3', 'changed, critical', '`2` → `3`', 'notInfected', '-', '1'],
      ['03a', 'src/b.ts', '5', 'k4', 'changed', '`n >= 2` → `n > 2`', 'notInfected', '-', '1'],
    ]);
  });

  it('変異コードに改行と縦棒が含まれる → 各候補の値を対応する行と列に収める', () => {
    const table = candidatesTable(
      report(
        gap('k1', { original: 'a | b\nc || d', replacement: 'e |\nf' }),
        gap('k2', { original: 'x', replacement: 'y|z' }),
        gap('k3', { original: 'p\r\nq', replacement: 'r' }),
      ),
    );
    const data = rows(table);
    expect(data).toHaveLength(3);
    for (const row of data) {
      expect(row).toHaveLength(9);
    }
    expect(data[0]).toEqual([
      '01a',
      'src/a.ts',
      '2',
      'k1',
      'changed',
      '`a \\| b\\nc \\|\\| d` → `e \\|\\nf`',
      'notInfected',
      '-',
      '1',
    ]);
    expect(data[1]?.[3]).toBe('k2');
    expect(data[1]?.[5]).toBe('`x` → `y\\|z`');
    expect(data[2]?.[3]).toBe('k3');
    expect(data[2]?.[5]).toBe('`p\\nq` → `r`');
  });

  it('長い変異コード → 40 文字はそのまま、41 文字は 40 文字と省略記号で省く', () => {
    const table = candidatesTable(
      report(
        gap('k1', { original: 'a'.repeat(40), replacement: 'x' }),
        gap('k2', { original: 'a'.repeat(41), replacement: 'y' }),
      ),
    );
    const data = rows(table);
    expect(data[0]?.[5]).toBe(`\`${'a'.repeat(40)}\` → \`x\``);
    expect(data[1]?.[5]).toBe(`\`${'a'.repeat(40)}…\` → \`y\``);
  });

  it('変異コードにバッククォートが含まれる → 二重バッククォートで囲む', () => {
    const table = candidatesTable(report(gap('k1', { original: '`a`', replacement: '`b`' })));
    expect(rows(table)[0]?.[5]).toBe('`` `a` `` → `` `b` ``');
  });

  it('1 組 53 件と次の組 → 01a・01z・01aa・01az・01ba・02a を含む全 ID が一意で各変異と 9 列の対応を保つ', () => {
    const gaps = [
      ...Array.from({ length: 53 }, (_, index) => gap(`a${index}`)),
      gap('b0', { file: 'src/b.ts' }),
    ];
    const table = candidatesTable(report(...gaps));
    const data = rows(table);
    expect(data).toHaveLength(54);
    for (const row of data) {
      expect(row).toHaveLength(9);
    }
    const ids = data.map((row) => row[0]);
    expect(new Set(ids).size).toBe(54);
    expect(ids[0]).toBe('01a');
    expect(ids[25]).toBe('01z');
    expect(ids[26]).toBe('01aa');
    expect(ids[51]).toBe('01az');
    expect(ids[52]).toBe('01ba');
    expect(ids[53]).toBe('02a');
    expect(data[0]?.[3]).toBe('a0');
    expect(data[52]?.[3]).toBe('a52');
    expect(data[53]?.[3]).toBe('b0');
  });
});
