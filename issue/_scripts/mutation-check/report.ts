/** mutator の標準レポートから work が判断に使う情報を取り出す。 */
import { classifyGaps, type AgentGap, type SelectionReason } from './classify.ts';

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
  readonly selectionReasons?: readonly SelectionReason[];
}

export interface WorkReport {
  readonly score: number | null;
  readonly counts: Readonly<Record<string, number>>;
  readonly actionable: readonly AgentGap[];
  readonly reference: number;
  readonly childProcessTest: number;
  readonly warnings: readonly Warning[];
}

const TEST_FILE = /(\.test\.|\.spec\.|(^|\/)__tests__\/)/;

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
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
    Array.isArray(value.gaps) &&
    value.gaps.every(
      (item: unknown) =>
        record(item) &&
        typeof item.key === 'string' &&
        typeof item.file === 'string' &&
        typeof item.gap === 'string' &&
        typeof item.line === 'number',
    ) &&
    Array.isArray(value.warnings) &&
    value.warnings.every(
      (item: unknown) =>
        record(item) && typeof item.kind === 'string' && typeof item.message === 'string',
    ) &&
    (value.selectionReasons === undefined ||
      (Array.isArray(value.selectionReasons) &&
        value.selectionReasons.every(
          (item: unknown) =>
            record(item) &&
            typeof item.key === 'string' &&
            Array.isArray(item.tests) &&
            item.tests.every((id: unknown) => typeof id === 'string'),
        )))
  );
}

/** 対応対象と子プロセス以外の警告は、未知の項目も含めてそのまま渡す。 */
export function extractReport(raw: string, files: readonly string[]): WorkReport {
  const report: unknown = JSON.parse(raw);
  if (!validReport(report)) throw new Error('invalid mutator agent report');
  const { actionable, reference } = classifyGaps({
    gaps: report.gaps,
    files,
    tests: files.filter((file) => TEST_FILE.test(file)),
    reasons: report.selectionReasons ?? [],
  });
  const warnings = report.warnings.filter((warning) => warning.kind !== 'childProcessTest');
  return {
    score: report.score,
    counts: report.counts,
    actionable,
    reference: reference.length,
    childProcessTest: report.warnings.length - warnings.length,
    warnings,
  };
}
