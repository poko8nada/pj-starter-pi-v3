import { addMutationCheck } from '../../issue-management/index.ts';
import type { WorkReport } from '../report/index.ts';

type Summary = Pick<WorkReport, 'score' | 'actionableCount' | 'reference'>;

export interface MutationRecord {
  readonly since: string | null;
  readonly commits: readonly string[];
  readonly complete: (since: string, report: Summary) => string;
}

interface Decision {
  readonly kind: string;
  readonly fields: ReadonlyMap<string, string>;
}

/** 判断の分類。Fixed は内訳を必須にする。 */
const CLASSIFICATION =
  /^(?:Fixed \/ (?:Test|Implementation|Simplification)|Equivalent|Excluded|Deferred)$/;
const HEAD_LINE = /^- D\d+: (.+)$/;
const FIELD_LINE = /^\s+- (Analysis|Proposal|Result|Review): (\S.*)$/;
const REQUIRED_FIELDS = ['Analysis', 'Proposal'] as const;
const TARGETS_PREFIX = 'Targets: ';

/** 判断のリストを読み、形式が崩れていれば null を返す。 */
function decisionsOf(lines: readonly string[]): readonly Decision[] | null {
  const decisions: Decision[] = [];
  let head: { readonly kind: string } | null = null;
  let fields: Map<string, string> | null = null;
  const close = (): boolean => {
    const current = fields;
    if (head === null) return true;
    if (current === null || !REQUIRED_FIELDS.every((name) => current.has(name))) return false;
    decisions.push({ kind: head.kind, fields: current });
    return true;
  };
  for (const line of lines) {
    if (line.startsWith('- ')) {
      if (!close()) return null;
      const found = HEAD_LINE.exec(line);
      if (found?.[1] === undefined) return null;
      const parts = found[1].split(' — ');
      const [kind, targets, location] = parts;
      if (
        parts.length !== 3 ||
        kind === undefined ||
        !CLASSIFICATION.test(kind) ||
        targets === undefined ||
        !targets.startsWith(TARGETS_PREFIX) ||
        targets.length <= TARGETS_PREFIX.length ||
        location === undefined ||
        location.trim() === ''
      ) {
        return null;
      }
      head = { kind };
      fields = new Map();
      continue;
    }
    const found = FIELD_LINE.exec(line);
    if (found?.[1] === undefined || found[2] === undefined || fields === null) return null;
    if (found[1] !== 'Review' && fields.has(found[1])) return null;
    fields.set(found[1], found[2]);
  }
  if (!close()) return null;
  return decisions.length > 0 ? decisions : null;
}

/** Fixed の判断の Result にあるコミットを取り出す。1つに揃わなければ空。 */
function fixedCommits(decisions: readonly Decision[]): readonly string[] {
  const fixed = decisions.filter((decision) => decision.kind.startsWith('Fixed / '));
  if (fixed.length === 0) return [];
  const commits = new Set<string>();
  for (const decision of fixed) {
    const result = decision.fields.get('Result');
    const found = result === undefined ? null : /commit ([a-f0-9]{4,64})/.exec(result);
    if (found?.[1] === undefined) return [];
    commits.add(found[1]);
  }
  return commits.size === 1 ? [...commits] : [];
}

const CHECK_PLACEHOLDER =
  /^\| *Check *\| *<ref> *\| *<score> *\| *<actionable> *\| *<reference> *\|$/;
const CHECK_RESULT =
  /^\| *Check *\| *([a-f0-9]{4,64}) *\| *(?:n\/a|\d+(?:\.\d+)?%) *\| *\d+ *\| *\d+ *\|$/;
const RESULTS_HEADER = '|Run|Since|Score|Actionable|Reference|';
const DIVIDER = /^\| *-+ *\| *-+ *\| *-+ *\| *-+ *\| *-+ *\|$/;

/** 結果表を検証し、Verify なら Check の Since を返す。 */
function resultsOf(
  content: readonly string[],
  verify: boolean,
): { readonly since: string | null; readonly decisionsAt: number } {
  const decisionsAt = content.indexOf('### Decisions');
  const headings = content.filter((line) => line.startsWith('### ')).length;
  if (headings !== 1 || decisionsAt <= 0) throw new Error('invalid Mutation check layout');
  const table = content.slice(0, decisionsAt);
  const [header, divider, row] = table;
  if (
    table.length !== 3 ||
    header?.replaceAll(' ', '') !== RESULTS_HEADER ||
    divider === undefined ||
    !DIVIDER.test(divider)
  ) {
    throw new Error('invalid Mutation check results table');
  }
  if (!verify) {
    if (row === undefined || !CHECK_PLACEHOLDER.test(row)) {
      throw new Error('Mutation check result already recorded or invalid');
    }
    return { since: null, decisionsAt };
  }
  const since = CHECK_RESULT.exec(row ?? '')?.[1];
  if (since === undefined) throw new Error('Verify requires a recorded Check');
  return { since, decisionsAt };
}

/** 実行前に段階と記録先を確定し、検査に成功したときだけ更新後の本文を作る。 */
export function prepareRecord(body: string, verify: boolean): MutationRecord {
  const separator = body.includes('\r\n') ? '\r\n' : '\n';
  const lines = (verify ? body : addMutationCheck(body)).split(separator);
  const start = lines.findIndex((line) => line.trimEnd() === '## Mutation check');
  if (start < 0) throw new Error('missing Mutation check');
  if (lines.slice(start + 1).some((line) => line.trimEnd() === '## Mutation check')) {
    throw new Error('invalid Mutation check layout');
  }
  const section: number[] = [];
  const content: string[] = [];
  for (const [offset, line] of lines.slice(start + 1).entries()) {
    if (line.startsWith('## ')) {
      break;
    }
    if (line.trim()) {
      section.push(start + 1 + offset);
      content.push(line.trimEnd());
    }
  }
  const { since, decisionsAt } = resultsOf(content, verify);
  const decisionLines = content.slice(decisionsAt + 1);
  if (!verify && decisionLines.some((line) => /^- D\d+:/.test(line))) {
    throw new Error('Check requires an unused Mutation check record');
  }
  const decisions = verify ? decisionsOf(decisionLines) : null;
  if (verify && decisions === null) throw new Error('Verify requires recorded decisions');
  const commits = decisions === null ? [] : fixedCommits(decisions);
  if (verify && commits.length === 0) throw new Error('Verify requires a Fixed Result commit');
  const checkLine = section[2];
  if (checkLine === undefined) throw new Error('invalid Mutation check layout');
  return {
    since,
    commits: verify ? commits : [],
    complete(base, report) {
      const next = [...lines];
      const score = report.score === null ? 'n/a' : `${(report.score * 100).toFixed(1)}%`;
      const run = verify ? 'Verify' : 'Check';
      const row = `| ${run} | ${base} | ${score} | ${report.actionableCount} | ${report.reference} |`;
      if (verify) next.splice(checkLine + 1, 0, row);
      else next[checkLine] = row;
      return next.join(separator);
    },
  };
}
