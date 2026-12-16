import { classifyGaps } from './classify.ts';
import type { ChangedLines } from '../range/index.ts';
import type { AgentGap, Reason, Simplify, Variant } from './types.ts';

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

interface GapGroup {
  readonly file: string;
  readonly line: number;
  readonly reasons: readonly Reason[];
  readonly variants: readonly Variant[];
}

export interface WorkReport extends Pick<
  AgentReport,
  'score' | 'counts' | 'warnings' | 'comparison'
> {
  readonly actionableCount: number;
  readonly actionable: readonly GapGroup[];
  readonly reference: number;
  readonly childProcessTest: number;
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function records(value: unknown, valid: (item: Record<string, unknown>) => boolean): boolean {
  return Array.isArray(value) && value.every((item: unknown) => record(item) && valid(item));
}

const SIMPLIFY_KINDS: ReadonlySet<string> = new Set([
  'statement',
  'block',
  'condition',
  'optionalChain',
  'methodCall',
]);

function isSimplify(value: unknown): value is Simplify {
  return typeof value === 'string' && SIMPLIFY_KINDS.has(value);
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
        typeof item.column === 'number' &&
        Number.isInteger(item.column) &&
        item.column > 0 &&
        typeof item.original === 'string' &&
        typeof item.replacement === 'string' &&
        typeof item.coveredByCount === 'number' &&
        Number.isInteger(item.coveredByCount) &&
        item.coveredByCount >= 0 &&
        (item.simplify === undefined || isSimplify(item.simplify)) &&
        (item.childProcess === undefined || typeof item.childProcess === 'boolean') &&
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

/** 同じファイル・開始行・抽出理由ごとにまとめ、詳細は元のレポートに残す。 */
function groupGaps(selected: ReturnType<typeof classifyGaps>): readonly GapGroup[] {
  const groups = new Map<string, GapGroup & { readonly variants: Variant[] }>();
  for (const { gap, reasons } of selected) {
    const {
      file,
      line,
      key,
      column,
      original,
      replacement,
      coveredByCount,
      simplify,
      childProcess,
    } = gap;
    const id = JSON.stringify([file, line, reasons]);
    const variant: Variant = {
      key,
      column,
      gap: gap.gap,
      original,
      replacement,
      coveredByCount,
      ...(simplify ? { simplify } : {}),
      ...(childProcess ? { childProcess } : {}),
    };
    const group = groups.get(id);
    if (group) group.variants.push(variant);
    else groups.set(id, { file, line, reasons, variants: [variant] });
  }
  return [...groups.values()];
}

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
  const selected = classifyGaps({ gaps: report.gaps, changes, regressions });
  const warnings = report.warnings.filter((warning) => warning.kind !== 'childProcessTest');
  return {
    score: report.score,
    counts: report.counts,
    actionableCount: selected.length,
    actionable: groupGaps(selected),
    comparison: report.comparison,
    reference: report.gaps.length - selected.length,
    childProcessTest: report.warnings.length - warnings.length,
    warnings,
  };
}

const TABLE_HEADER = [
  '| ID | File | Line | Key | Reason | Mutation | Gap | Simplify | Cov |',
  '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
];

const CODE_LIMIT = 40;

/** 表のセルを崩さないよう、改行と縦棒を逃がす。長いコードは末尾を省く。 */
function code(value: string): string {
  const escaped = value.replaceAll('\r\n', '\n').replaceAll('\n', '\\n').replaceAll('|', '\\|');
  const text = escaped.length > CODE_LIMIT ? `${escaped.slice(0, CODE_LIMIT)}…` : escaped;
  return text.includes('`') ? `\`\` ${text} \`\`` : `\`${text}\``;
}

/** 候補を1変異1行の表にする。ID はグループ番号と変異の英字で、表の上書き後も判断を照合する。 */
export function candidatesTable(report: WorkReport): string {
  const lines = [...TABLE_HEADER];
  let previousFile: string | null = null;
  for (const [groupIndex, group] of report.actionable.entries()) {
    const number = String(groupIndex + 1).padStart(2, '0');
    for (const [variantIndex, variant] of group.variants.entries()) {
      const first = variantIndex === 0;
      const id = `${number}${String.fromCharCode(97 + variantIndex)}`;
      const file = first && group.file !== previousFile ? group.file : '';
      const line = first ? String(group.line) : '';
      const reason = first ? group.reasons.join(', ') : '';
      const mutation = `${code(variant.original)} → ${code(variant.replacement)}`;
      const simplify = variant.simplify ?? '-';
      const cov = `${variant.coveredByCount}${variant.childProcess ? ' (childProcess)' : ''}`;
      lines.push(
        `| ${id} | ${file} | ${line} | ${variant.key} | ${reason} | ${mutation} | ${variant.gap} | ${simplify} | ${cov} |`,
      );
    }
    previousFile = group.file;
  }
  return lines.join('\n');
}
