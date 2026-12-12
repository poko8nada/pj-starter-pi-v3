import { classifyGaps } from './classify.ts';
import type { ChangedLines } from './range.ts';
import type { AgentGap } from './types.ts';

interface Warning {
  readonly kind: string;
  readonly message: string;
}

interface AgentReport {
  readonly version: 1;
  readonly score: number | null;
  readonly counts: Readonly<Record<string, number>>;
  readonly gaps: readonly AgentGap[];
  readonly warnings: readonly Warning[];
  readonly comparison: 'available' | 'unavailable';
  readonly findings: readonly { readonly kind: string; readonly key?: string }[];
}

export interface WorkReport extends Pick<
  AgentReport,
  'score' | 'counts' | 'warnings' | 'comparison'
> {
  readonly actionable: readonly AgentGap[];
  readonly reference: number;
  readonly childProcessTest: number;
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function records(value: unknown, valid: (item: Record<string, unknown>) => boolean): boolean {
  return Array.isArray(value) && value.every((item: unknown) => record(item) && valid(item));
}

function validReport(value: unknown): value is AgentReport {
  return (
    record(value) &&
    value.version === 1 &&
    (value.score === null ||
      (typeof value.score === 'number' && value.score >= 0 && value.score <= 1)) &&
    record(value.counts) &&
    Object.values(value.counts).every(
      (n) => typeof n === 'number' && Number.isInteger(n) && n >= 0,
    ) &&
    records(
      value.gaps,
      (item) =>
        typeof item.key === 'string' &&
        typeof item.file === 'string' &&
        typeof item.gap === 'string' &&
        typeof item.line === 'number' &&
        Number.isInteger(item.line) &&
        item.line > 0 &&
        typeof item.original === 'string' &&
        (item.critical === undefined || typeof item.critical === 'boolean'),
    ) &&
    records(
      value.warnings,
      (item) => typeof item.kind === 'string' && typeof item.message === 'string',
    ) &&
    (value.comparison === 'available' || value.comparison === 'unavailable') &&
    records(
      value.findings,
      (item) =>
        typeof item.kind === 'string' &&
        (item.kind !== 'detectionRegression' || typeof item.key === 'string'),
    )
  );
}

/** 対応対象と子プロセス以外の警告は、未知の項目も含めてそのまま渡す。 */
export function extractReport(
  raw: string,
  changes: ReadonlyMap<string, readonly ChangedLines[]>,
): WorkReport {
  const report: unknown = JSON.parse(raw);
  if (!validReport(report)) throw new Error('invalid mutator agent report');
  const regressions = new Set<string>();
  for (const finding of report.findings) {
    if (finding.kind === 'detectionRegression' && finding.key !== undefined) {
      regressions.add(finding.key);
    }
  }
  const actionable = classifyGaps({ gaps: report.gaps, changes, regressions });
  const warnings = report.warnings.filter((warning) => warning.kind !== 'childProcessTest');
  return {
    score: report.score,
    counts: report.counts,
    actionable,
    comparison: report.comparison,
    reference: report.gaps.length - actionable.length,
    childProcessTest: report.warnings.length - warnings.length,
    warnings,
  };
}
