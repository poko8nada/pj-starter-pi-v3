/**
 * mutator の agent レポートの形。この機能は持たない、外部の形を写す。
 *
 * 何をする物か
 * - `anAgentReport(parts)` は、`--reporter agent` が stdout に出す JSON を組み立てる。
 * - `aGap(parts)` は、その中の指摘を 1 件組み立てる。
 * - 省略した項目は、試行で観測した実際の値（`score: null`・`counts: {}`・`mutants: 0`）になる。
 *
 * 何をしないか
 * - ファイルを書かない。プロセスもソケットも開かない。テストの外から呼ばれても、拒否せず待ち続けずに返る。
 */

/** agent レポートの材料 */
export interface ReportParts {
  readonly counts?: Readonly<Record<string, number>>;
  readonly gaps?: readonly unknown[];
  readonly reasons?: readonly unknown[];
}

/** 指摘の材料 */
export interface GapParts {
  readonly key?: string;
  readonly reason?: string;
  readonly recheck?: boolean;
  readonly file?: string;
  readonly line?: number;
  readonly original?: string;
  readonly replacement?: string;
}

/** agent レポートを組み立てる */
export function anAgentReport(parts: ReportParts = {}): string {
  return JSON.stringify({
    version: 1,
    estimate: { durationMs: 0, workers: 1, mutants: 0, historySamples: 0 },
    scope: 'diff',
    comparison: 'unavailable',
    findings: [],
    score: null,
    counts: parts.counts ?? {},
    gaps: parts.gaps ?? [],
    ...(parts.reasons === undefined ? {} : { selectionReasons: parts.reasons }),
    warnings: [],
  });
}

/** 指摘を 1 件組み立てる */
export function aGap(parts: GapParts = {}): unknown {
  return {
    key: parts.key ?? 'k1',
    gap: parts.reason ?? 'notDetected',
    ...(parts.recheck === true ? { recheck: true } : {}),
    file: parts.file ?? 'lib/a.ts',
    line: parts.line ?? 4,
    original: parts.original ?? 'a > b',
    replacement: parts.replacement ?? 'a >= b',
  };
}
