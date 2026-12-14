import { addMutationCheck } from '../../issue-management/index.ts';
import type { WorkReport } from '../report/index.ts';

type Summary = Pick<WorkReport, 'score' | 'actionableCount' | 'reference'>;

export interface MutationRecord {
  readonly since: string | null;
  readonly commits: readonly string[];
  readonly complete: (since: string, report: Summary) => string;
}

/** ヘッダーと区切りを検証し、空の表にだけ結果を追記する。 */
function table(lines: readonly string[], filled: boolean): void {
  const [header, divider, row] = lines;
  if (
    header?.replaceAll(' ', '') !== '|Score|Actionable|Reference|' ||
    divider === undefined ||
    !/^\| *-+ *\| *-+ *\| *-+ *\|$/.test(divider)
  ) {
    throw new Error('invalid Mutation check table');
  }
  if (filled) {
    if (
      row === undefined ||
      lines.length !== 3 ||
      !/^\| *(?:n\/a|\d+(?:\.\d+)?%) *\| *\d+ *\| *\d+ *\|$/.test(row)
    ) {
      throw new Error('Verify requires a recorded Check');
    }
  } else if (lines.length !== 2) {
    throw new Error('Mutation check result already recorded or invalid');
  }
}

/** 実行前に段階と記録先を確定し、検査に成功したときだけ更新後の本文を作る。 */
export function prepareRecord(body: string, verify: boolean): MutationRecord {
  const separator = body.includes('\r\n') ? '\r\n' : '\n';
  const lines = (verify ? body : addMutationCheck(body)).split(separator);
  const start = lines.findIndex((line) => line.trimEnd() === '## Mutation check');
  if (start < 0) throw new Error('missing Mutation check');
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
  const [sinceLine, checkLine] = content;
  const actions = content.indexOf('### Actions');
  const last = content.indexOf('### Verify');
  if (
    sinceLine === undefined ||
    checkLine !== '### Check' ||
    actions < 2 ||
    last <= actions ||
    lines.slice(start + 1).some((line) => line.trimEnd() === '## Mutation check')
  ) {
    throw new Error('invalid Mutation check layout');
  }
  table(content.slice(2, actions), verify);
  table(content.slice(last + 1), false);
  const notes = content.slice(actions + 1, last);
  const commitLines = notes.filter((line) => line.startsWith('- Commit:'));
  const [commitLine] = commitLines;
  if (commitLines.length !== 1 || commitLine === undefined) {
    throw new Error('expected one Actions commit field');
  }
  const commit = commitLine.slice('- Commit:'.length).trim();
  const since = /^- Since: ([a-f0-9]{4,64})$/.exec(sinceLine)?.[1] ?? null;
  if (verify) {
    if (
      !since ||
      !/^[a-f0-9]{4,64}$/.test(commit) ||
      !notes.some((line) => /^- Fixed: \S/.test(line))
    ) {
      throw new Error('Verify requires Since, Fixed and one Actions commit');
    }
  } else if (
    sinceLine !== '- Since: <ref>' ||
    commit !== '-' ||
    notes.some((line) => /^- (Fixed|Accepted|Excluded|Deferred):/.test(line))
  ) {
    throw new Error('Check requires an unused Mutation check record');
  }
  const anchor = section[verify ? section.length - 1 : actions - 1];
  const sinceAt = section[0];
  if (anchor === undefined || sinceAt === undefined) {
    throw new Error('invalid Mutation check layout');
  }
  const insert = anchor + 1;
  return {
    since,
    commits: verify ? [commit] : [],
    complete(base, report) {
      const next = [...lines];
      if (!verify) next[sinceAt] = `- Since: ${base}`;
      const score = report.score === null ? 'n/a' : `${(report.score * 100).toFixed(1)}%`;
      next.splice(insert, 0, `| ${score} | ${report.actionableCount} | ${report.reference} |`);
      return next.join(separator);
    },
  };
}
