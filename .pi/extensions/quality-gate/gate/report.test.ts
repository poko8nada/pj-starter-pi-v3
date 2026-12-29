import { DEFAULT_MAX_BYTES, DEFAULT_MAX_LINES } from '@earendil-works/pi-coding-agent';
import { describe, expect, it } from 'vitest';
import {
  buildCouldNotRunMessage,
  buildGateMessage,
  type CheckOutcome,
  type GateFailureReport,
} from './report.ts';

function outcome(overrides: Partial<CheckOutcome> = {}): CheckOutcome {
  return { label: 'lint', status: 'violated', output: 'boom', ...overrides };
}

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

function lines(count: number): string[] {
  return Array.from({ length: count }, (_, index) => `line ${index}`);
}

describe('buildGateMessage', () => {
  it('違反 2 件と合格が混在する最終報告 → ヘッダ・対象・各検査の結果と出力・修正手順を全文で示す', () => {
    const first = outcome({ label: 'lint-fail' });
    const second = outcome({ label: 'format-fail' });
    const passed = outcome({ label: 'typecheck-pass', status: 'passed', output: '' });
    const attempt = 1;
    const maxAttempts = 3;

    const text = buildGateMessage(
      report({ outcomes: [first, second, passed], attempt, maxAttempts }),
    );
    const expected = [
      `[quality-gate] Automatic checks did not pass (attempt ${attempt}/${maxAttempts}): ${first.label}, ${second.label}.`,
      '',
      'Files touched in this run:',
      'a.ts',
      '',
      `### ${first.label}: FAILED`,
      '```',
      'boom',
      '```',
      '',
      `### ${second.label}: FAILED`,
      '```',
      'boom',
      '```',
      '',
      `### ${passed.label}: ok`,
      '',
      'Fix the violations reported above.',
      'Run the checks yourself if you need more detail:',
      '  pnpm format / pnpm lint / pnpm suppression-check / pnpm typecheck:staged <files>',
      'Do not weaken, disable, or reconfigure the checks themselves.',
      'Do not delete the offending file just to make the checks pass - fix the real problem.',
      'The full check suite runs again automatically after your next turn.',
    ].join('\n');

    expect(text).toBe(expected);
  });

  it('違反と実行不能が混在する最終報告 → 両者を見出しと手順で区別し、実行不能を修正対象外として残す', () => {
    const lint = outcome({ label: 'lint', output: 'no-unused-vars' });
    const passed = outcome({ label: 'suppression', status: 'passed', output: '' });
    const unrun = outcome({ label: 'typecheck', status: 'interrupted', output: 'timed out' });
    const text = buildGateMessage(report({ outcomes: [lint, passed, unrun] }));
    const expected = [
      '[quality-gate] Automatic checks did not pass (attempt 1/3): lint (COULD NOT RUN: typecheck).',
      '',
      'Files touched in this run:',
      'a.ts',
      '',
      '### lint: FAILED',
      '```',
      'no-unused-vars',
      '```',
      '',
      '### suppression: ok',
      '',
      '### typecheck: COULD NOT RUN',
      '```',
      'timed out',
      '```',
      '',
      'Fix the violations reported above.',
      'The checks marked COULD NOT RUN (typecheck) are not violations; do not try to fix them.',
      'Run the checks yourself if you need more detail:',
      '  pnpm format / pnpm lint / pnpm suppression-check / pnpm typecheck:staged <files>',
      'Do not weaken, disable, or reconfigure the checks themselves.',
      'Do not delete the offending file just to make the checks pass - fix the real problem.',
      'The full check suite runs again automatically after your next turn.',
    ].join('\n');

    expect(text).toBe(expected);
  });

  it('行数が上限ちょうど → 切り詰めずに最後の行まで示す', () => {
    const output = lines(DEFAULT_MAX_LINES);

    const text = buildGateMessage(report({ outcomes: [outcome({ output: output.join('\n') })] }));

    expect(text).not.toContain('[output truncated:');
    expect(text).toContain(output.at(-1) ?? '');
  });

  it('行数が上限を超える → 先頭を残し、省略した行数を示す', () => {
    const output = lines(DEFAULT_MAX_LINES + 3);

    const text = buildGateMessage(report({ outcomes: [outcome({ output: output.join('\n') })] }));

    expect(text).toContain('line 0');
    expect(text).toContain('[output truncated: 3 more line(s) omitted]');
    expect(text).not.toContain(`line ${DEFAULT_MAX_LINES}`);
  });

  it('バイト数が上限ちょうど → 切り詰めずに全体を示す', () => {
    const output = 'x'.repeat(DEFAULT_MAX_BYTES);

    const text = buildGateMessage(report({ outcomes: [outcome({ output })] }));

    expect(text).not.toContain('[output truncated:');
    expect(text).toContain(output);
  });

  it('バイト数が上限を超える → 先頭の行を残し、省略した行数を示す', () => {
    const output = ['first line', 'x'.repeat(DEFAULT_MAX_BYTES)].join('\n');

    const text = buildGateMessage(report({ outcomes: [outcome({ output })] }));

    expect(text).toContain('first line');
    expect(text).toContain('[output truncated: 1 more line(s) omitted]');
  });
});

describe('buildCouldNotRunMessage', () => {
  it('合格と実行不能が混在する報告 → 実行不能の検査だけを区画と改行付きで並べる', () => {
    const text = buildCouldNotRunMessage({
      outcomes: [
        outcome({ label: 'lint', status: 'passed', output: 'hidden' }),
        outcome({ label: 'typecheck', status: 'interrupted', output: 'cut' }),
        outcome({ label: 'suppression', status: 'interrupted', output: 'timed out' }),
      ],
      relativePaths: ['a.ts'],
      skippedPaths: ['gone.ts'],
    });
    const expected = [
      '[quality-gate] Some checks could not run: typecheck, suppression.',
      '',
      'Files touched in this run:',
      'a.ts',
      '',
      'Skipped (deleted or git-ignored, not checked):',
      'gone.ts',
      '',
      '### typecheck: COULD NOT RUN',
      '```',
      'cut',
      '```',
      '',
      '### suppression: COULD NOT RUN',
      '```',
      'timed out',
      '```',
    ].join('\n');

    expect(text).toBe(expected);
  });
});
