/**
 * 品質ゲートの通知の文面を組み立てる `buildGateMessage` と `buildEarlyMessage` を試す。
 *
 * 報告の文面と、出力の切詰めの境界を見る。対象の絞り込みは `targets.test.ts`、検査の実行とフィンガープリントは入口 `index.test.ts` が見る。
 * 期待する値は、factory に渡した値から組む。
 */

import { DEFAULT_MAX_BYTES, DEFAULT_MAX_LINES } from '@earendil-works/pi-coding-agent';
import { describe, expect, it } from 'vitest';
import {
  buildEarlyMessage,
  buildGateMessage,
  type CheckOutcome,
  type EarlyReport,
  type GateFailureReport,
} from './report.ts';

/** 1 つの検査結果を作る。 */
function outcome(overrides: Partial<CheckOutcome> = {}): CheckOutcome {
  return { label: 'lint', status: 'violated', output: 'boom', ...overrides };
}

/** 失敗レポートの入力を作る。 */
function report(overrides: Partial<GateFailureReport> = {}): GateFailureReport {
  return {
    outcomes: [outcome()],
    attempt: 1,
    maxAttempts: 3,
    relativePaths: ['a.ts'],
    skippedPaths: [],
    isFinalAttempt: false,
    ...overrides,
  };
}

/** 早期検査の通知の入力を作る。 */
function earlyReport(overrides: Partial<EarlyReport> = {}): EarlyReport {
  return {
    outcomes: [outcome()],
    relativePaths: ['a.ts'],
    skippedPaths: [],
    ...overrides,
  };
}

/** 見出しは 1 行目だけを取り出して比べる。 */
function firstLine(text: string): string {
  return text.split('\n')[0] ?? '';
}

/** 指定した行数の出力を作る。 */
function lines(count: number): string[] {
  return Array.from({ length: count }, (_, index) => `line ${index}`);
}

describe('buildGateMessage', () => {
  it('(happy) 失敗した検査と試行回数 → 1 行目に並び、成功した検査は出ない', () => {
    const first = outcome({ label: 'lint-fail' });
    const second = outcome({ label: 'format-fail' });
    const passed = outcome({ label: 'typecheck-pass', status: 'passed', output: '' });
    const attempt = 1;
    const maxAttempts = 3;

    const head = firstLine(
      buildGateMessage(report({ outcomes: [first, second, passed], attempt, maxAttempts })),
    );

    expect(head).toContain(first.label);
    expect(head).toContain(second.label);
    expect(head).toContain(`${attempt}/${maxAttempts}`);
    expect(head).not.toContain(passed.label);
  });

  it('(happy) 失敗した検査と成功した検査 → 出力は失敗したセクションにだけ出る', () => {
    const hidden = 'should-be-hidden';
    const shown = 'boom';

    const text = buildGateMessage(
      report({
        outcomes: [
          outcome({ label: 'lint-pass', status: 'passed', output: hidden }),
          outcome({ label: 'typecheck-fail', status: 'violated', output: shown }),
        ],
      }),
    );

    expect(text).not.toContain(hidden);
    expect(text).toContain(shown);
  });

  it('(happy) 検査から外れたパス → 一覧にそのパスが出る', () => {
    const skipped = 'gone.ts';
    const touched = 'a.ts';

    const text = buildGateMessage(report({ relativePaths: [touched], skippedPaths: [skipped] }));

    expect(text).toContain(skipped);
  });

  it('(empty) 変更したファイルがない → (none) を出す', () => {
    const text = buildGateMessage(report({ relativePaths: [], skippedPaths: [] }));

    expect(text).toContain('Files touched in this run: (none)');
  });

  it('(happy) 変更したファイルがある → そのパスを出し、(none) は出さない', () => {
    const touched = 'touched-a.ts';

    const text = buildGateMessage(report({ relativePaths: [touched], skippedPaths: [] }));

    expect(text).toContain(touched);
    expect(text).not.toContain('(none)');
  });

  it('(boundary) 行数が上限を超える出力 → 切り詰めて省略した行数を告げる', () => {
    const output = lines(DEFAULT_MAX_LINES + 10).join('\n');

    const text = buildGateMessage(report({ outcomes: [outcome({ output })] }));

    expect(text).toContain('[output truncated:');
    expect(text).toContain('more line(s) omitted]');
  });

  it('(boundary) 1 行がバイト数の上限を超える出力 → 切り詰める', () => {
    const output = 'x'.repeat(DEFAULT_MAX_BYTES + 1000);

    const text = buildGateMessage(report({ outcomes: [outcome({ output })] }));

    expect(text).toContain('[output truncated:');
    expect(text).toContain('more line(s) omitted]');
  });

  it('(boundary) 上限未満の出力 → 切り詰めず、最後の行まで出す', () => {
    const output = lines(DEFAULT_MAX_LINES - 1);

    const text = buildGateMessage(report({ outcomes: [outcome({ output: output.join('\n') })] }));

    expect(text).not.toContain('[output truncated:');
    expect(text).toContain(output[output.length - 1] ?? '');
  });

  it('(happy) 最終試行 → 最後の自動再試行であることを告げる', () => {
    const text = buildGateMessage(report({ isFinalAttempt: true }));

    expect(firstLine(text)).toContain('Final attempt');
    expect(text).toContain('This is the last automatic retry');
  });
});

describe('buildEarlyMessage', () => {
  it('(empty) 早期検査の lint と型チェックがともに成功 → 通知を作らない', () => {
    const early = earlyReport({
      outcomes: [
        outcome({ label: 'lint', status: 'passed', output: '' }),
        outcome({ label: 'typecheck', status: 'passed', output: '' }),
      ],
    });

    expect(buildEarlyMessage(early)).toBeUndefined();
  });

  it('(error) 早期検査に違反がある → 違反した検査の名前を 1 行目に出す', () => {
    const early = earlyReport({
      outcomes: [
        outcome({ label: 'lint', status: 'violated', output: 'boom' }),
        outcome({ label: 'typecheck', status: 'passed', output: '' }),
      ],
    });

    const text = buildEarlyMessage(early) ?? '';

    expect(firstLine(text)).toContain('lint');
  });

  it('(happy) 早期検査の違反 → 検査した範囲をこのターンとして書く', () => {
    const text = buildEarlyMessage(earlyReport()) ?? '';

    expect(text).toContain('Files touched in this turn:');
  });
});
