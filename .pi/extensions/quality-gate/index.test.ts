import { join } from 'node:path';
import type { SessionBoundaryDraft } from '@earendil-works/pi-coding-agent';
import { describe, expect, it } from 'vitest';
import { agentEnd, turnEnd, wiringSetup } from './wiring.fixture.ts';

function lintCalls(setup: ReturnType<typeof wiringSetup>) {
  return setup.toolCalls('oxlint');
}

describe('ターンの早期検査', () => {
  it('外部ツールと edit の変更が別ターンに分かれる → 各 turn_end はそのターンの差分だけを lint と型検査で調べる', async () => {
    const setup = wiringSetup();
    await setup.wiring.onAgentStart(setup.ctx);
    const a = setup.file('a.ts');
    const b = setup.file('b.ts');
    setup.setStatus(['b.ts']);

    await setup.wiring.onTurnEnd(turnEnd(), setup.ctx);
    expect(lintCalls(setup).at(-1)?.args).toContain(b);
    expect(lintCalls(setup).at(-1)?.args).not.toContain(a);
    expect(setup.typecheckTargets).toEqual(['b.ts']);
    expect(setup.scripts()).toEqual(['oxlint', 'tsc']);

    setup.wiring.onToolResult(
      { toolName: 'edit', isError: false, input: { path: 'a.ts' } },
      setup.ctx,
    );
    setup.setStatus(['b.ts', 'a.ts']);
    await setup.wiring.onTurnEnd(turnEnd(), setup.ctx);
    expect(lintCalls(setup).at(-1)?.args).toContain(a);
    expect(lintCalls(setup).at(-1)?.args).not.toContain(b);
    expect(setup.typecheckTargets.slice(1)).toEqual(['a.ts']);
    expect(setup.scripts()).toEqual(['oxlint', 'tsc', 'oxlint', 'tsc']);
  });

  it('早期検査で lint が違反 → 既存 entries を保ち、修正依頼や追加ターンをせず次の呼び出し用の entries を返す', async () => {
    const setup = wiringSetup();
    await setup.wiring.onAgentStart(setup.ctx);
    setup.file(
      'a.ts',
      "import { spawnSync } from 'node:child_process';\n// oxlint-disable-next-line max-params\nspawnSync('git', ['status']);\n",
    );
    setup.setStatus(['a.ts']);
    setup.setToolResult('oxlint', {
      code: 1,
      stdout: 'a.ts:1:1 no-unused-vars',
      stderr: 'lint detail',
    });
    setup.wiring.onToolResult(
      { toolName: 'edit', isError: false, input: { path: 'a.ts' } },
      setup.ctx,
    );
    const existing: SessionBoundaryDraft = {
      type: 'custom_message',
      customType: 'other-extension',
      content: 'keep me',
      display: false,
    };

    const result = await setup.wiring.onTurnEnd(turnEnd([existing]), setup.ctx);

    expect(result?.entries?.[0]).toEqual(existing);
    const entry = result?.entries?.at(-1);
    if (entry?.type !== 'custom_message') {
      throw new Error('early message must be a custom_message');
    }
    expect(entry.content).toContain('Early check did not pass: lint');
    expect(entry.content).toContain('a.ts');
    expect(entry.content).toContain('no-unused-vars');
    expect(entry.content).toContain('lint detail');
    expect(entry.content).not.toContain('### suppression: FAILED');
    expect(entry.content).not.toContain('### git-check: FAILED');
    expect(result?.continue).toBeUndefined();
    expect(setup.sent).toEqual([]);
    expect(setup.scripts()).toEqual(['oxlint', 'tsc']);
  });

  it('早期検査で実行不能と違反が混在 → 実行不能は出さず違反だけを entries で返す', async () => {
    const setup = wiringSetup();
    await setup.wiring.onAgentStart(setup.ctx);
    setup.file('a.ts');
    setup.setStatus(['a.ts']);
    setup.setToolResult('oxlint', { code: 1, stdout: 'violation-output', stderr: '' });
    setup.setToolResult('tsc', {
      code: 1,
      stdout: 'timed-out',
      stderr: '',
      killed: true,
    });
    setup.wiring.onToolResult(
      { toolName: 'edit', isError: false, input: { path: 'a.ts' } },
      setup.ctx,
    );

    const result = await setup.wiring.onTurnEnd(turnEnd(), setup.ctx);
    const entry = result?.entries?.[0];
    if (entry?.type !== 'custom_message') {
      throw new Error('early message must be a custom_message');
    }
    expect(entry.content).toContain('violation-output');
    expect(entry.content).not.toContain('COULD NOT RUN');
    expect(entry.content).not.toContain('timed-out');
    expect(setup.sent).toEqual([]);
  });

  it('早期検査で実行不能だけ → 何も返さず修正依頼も出さない', async () => {
    const setup = wiringSetup();
    await setup.wiring.onAgentStart(setup.ctx);
    setup.file('a.ts');
    setup.setStatus(['a.ts']);
    setup.setToolResult('tsc', {
      code: 1,
      stdout: 'timed out',
      stderr: '',
      killed: true,
    });
    setup.wiring.onToolResult(
      { toolName: 'edit', isError: false, input: { path: 'a.ts' } },
      setup.ctx,
    );

    expect(await setup.wiring.onTurnEnd(turnEnd(), setup.ctx)).toBeUndefined();
    expect(setup.sent).toEqual([]);
    expect(setup.notified).toEqual([]);
  });

  it('変更のないターンと実行 → 検査も報告も起こさない', async () => {
    const setup = wiringSetup();
    await setup.wiring.onAgentStart(setup.ctx);

    expect(await setup.wiring.onTurnEnd(turnEnd(), setup.ctx)).toBeUndefined();
    await setup.wiring.onAgentEnd(agentEnd(), setup.ctx);

    expect(setup.scripts()).toEqual([]);
    expect(setup.sent).toEqual([]);
    expect(setup.notified).toEqual([]);
  });

  it.each([
    { name: 'error', outcome: 'error' as const, stopReason: 'error' },
    { name: 'aborted', outcome: 'aborted' as const, stopReason: 'aborted' },
  ])(
    '$name で終わったターンと実行 → 変更があっても検査せず、前回の失敗を持ち越さない',
    async ({ outcome, stopReason }) => {
      const setup = wiringSetup();
      await setup.wiring.onAgentStart(setup.ctx);
      setup.file('a.ts');
      setup.setStatus(['a.ts']);
      setup.setToolResult('oxlint', { code: 1, stdout: 'no-unused-vars', stderr: '' });
      setup.wiring.onToolResult(
        { toolName: 'edit', isError: false, input: { path: 'a.ts' } },
        setup.ctx,
      );
      await setup.wiring.onAgentEnd(agentEnd(), setup.ctx);
      expect(setup.sent).toHaveLength(1);

      await setup.wiring.onAgentStart(setup.ctx);
      setup.wiring.onToolResult(
        { toolName: 'edit', isError: false, input: { path: 'a.ts' } },
        setup.ctx,
      );
      expect(await setup.wiring.onTurnEnd(turnEnd([], outcome), setup.ctx)).toBeUndefined();
      const scriptsAfterTurn = setup.scripts().length;
      await setup.wiring.onAgentEnd(agentEnd(stopReason), setup.ctx);
      expect(setup.scripts().length).toBe(scriptsAfterTurn);
      expect(setup.sent).toHaveLength(1);

      await setup.wiring.onAgentStart(setup.ctx);
      setup.setStatus([]);
      await setup.wiring.onAgentEnd(agentEnd(), setup.ctx);
      expect(setup.notified.some((note) => note.message.includes('still failing'))).toBe(false);
    },
  );
});

describe('実行全体の最終検査', () => {
  it('複数ターンの変更と途中で差分から消えた編集 → 全変更を lint 修正・整形・検証し、合格なら修正を求めない', async () => {
    const setup = wiringSetup();
    await setup.wiring.onAgentStart(setup.ctx);
    const a = setup.file('a.ts');
    const b = setup.file('b.ts');
    setup.setStatus(['b.ts']);
    await setup.wiring.onTurnEnd(turnEnd(), setup.ctx);
    setup.wiring.onToolResult(
      { toolName: 'edit', isError: false, input: { path: 'a.ts' } },
      setup.ctx,
    );
    setup.setStatus(['b.ts', 'a.ts']);
    await setup.wiring.onTurnEnd(turnEnd(), setup.ctx);
    const targetsAfterTurns = setup.typecheckTargets.length;
    const scriptsAfterTurns = setup.scripts().length;
    setup.setStatus(['b.ts']);

    await setup.wiring.onAgentEnd(agentEnd(), setup.ctx);

    expect(setup.scripts().slice(scriptsAfterTurns)).toEqual(['oxlint', 'oxfmt', 'oxlint', 'tsc']);
    expect(setup.toolCalls('oxlint').at(-2)?.args).toEqual(expect.arrayContaining([a, b]));
    expect(setup.toolCalls('oxlint').at(-1)?.args).toEqual(expect.arrayContaining([a, b]));
    expect(setup.toolCalls('oxfmt').at(-1)?.args).toEqual(expect.arrayContaining([a, b]));
    expect(setup.typecheckTargets.slice(targetsAfterTurns).toSorted()).toEqual(['a.ts', 'b.ts']);
    expect(setup.sent).toEqual([]);
    expect(setup.notified.at(-1)).toEqual({
      message: 'quality-gate: lint, suppression, git-check, typecheck passed',
      type: 'info',
    });
  });

  it('最終整形が抑制と Git 直接起動の違反を直す → 修正後の内容を検査して合格する', async () => {
    const setup = wiringSetup();
    await setup.wiring.onAgentStart(setup.ctx);
    setup.file(
      'a.ts',
      "import { execSync } from 'node:child_process';\n// oxlint-disable-next-line max-params\nexecSync('git status');\n",
    );
    setup.setStatus(['a.ts']);
    setup.setToolResult('oxfmt', () => {
      setup.write('a.ts', 'export const ok = 1;\n');
      return { code: 0, stdout: '', stderr: '' };
    });

    await setup.wiring.onAgentEnd(agentEnd(), setup.ctx);

    expect(setup.scripts()).toContain('oxfmt');
    expect(setup.sent).toEqual([]);
    expect(setup.notified.at(-1)).toEqual({
      message: 'quality-gate: lint, suppression, git-check, typecheck passed',
      type: 'info',
    });
  });

  it('無視対象・削除済み・対象外だけの実行終了 → 検査も報告も起こさない', async () => {
    const setup = wiringSetup();
    await setup.wiring.onAgentStart(setup.ctx);
    setup.file('ignored.ts');
    setup.file('a.png');
    setup.setIgnored(['ignored.ts']);
    setup.setStatus(['ignored.ts', 'a.png', 'deleted.ts']);

    await setup.wiring.onAgentEnd(agentEnd(), setup.ctx);

    expect(setup.scripts()).toEqual([]);
    expect(setup.sent).toEqual([]);
    expect(setup.notified).toEqual([]);
  });

  it('有効な変更に無視対象と削除済みが混在 → 有効なファイルだけを検査する', async () => {
    const setup = wiringSetup();
    await setup.wiring.onAgentStart(setup.ctx);
    const a = setup.file('a.ts');
    const ignored = setup.file('ignored.ts');
    const deleted = join(setup.dir, 'deleted.ts');
    setup.setIgnored(['ignored.ts']);
    setup.setStatus(['a.ts', 'ignored.ts', 'deleted.ts']);
    setup.setToolResult('oxlint', { code: 1, stdout: 'no-unused-vars', stderr: '' });

    await setup.wiring.onAgentEnd(agentEnd(), setup.ctx);

    expect(lintCalls(setup).at(-1)?.args).toContain(a);
    expect(lintCalls(setup).at(-1)?.args).not.toContain(ignored);
    expect(lintCalls(setup).at(-1)?.args).not.toContain(deleted);
    expect(setup.sent).toHaveLength(1);
    const content = setup.sent[0]?.content ?? '';
    expect(content).toContain('a.ts');
    expect(content).not.toContain('ignored.ts');
    expect(content).not.toContain('deleted.ts');
  });

  it('無視判定だけが失敗 → 削除済みを除き、残したファイルを検査する', async () => {
    const setup = wiringSetup();
    await setup.wiring.onAgentStart(setup.ctx);
    const a = setup.file('a.ts');
    const deleted = join(setup.dir, 'deleted.ts');
    setup.setStatus(['a.ts', 'deleted.ts']);
    setup.setIgnoredFailure();

    await setup.wiring.onAgentEnd(agentEnd(), setup.ctx);

    expect(lintCalls(setup).at(-1)?.args).toContain(a);
    expect(lintCalls(setup).at(-1)?.args).not.toContain(deleted);
    expect(setup.notified.at(-1)?.message).toContain('passed');
    expect(setup.sent).toEqual([]);
  });

  it('Git の変更一覧を取得できない → edit と write の記録だけで検査し、落ち着き時に制限を一度だけ通知する', async () => {
    const setup = wiringSetup();
    setup.breakGit();
    await setup.wiring.onAgentStart(setup.ctx);
    const a = setup.file('a.ts');
    const deleted = join(setup.dir, 'deleted.ts');
    setup.setIgnored(['ignored.ts']);
    setup.file('ignored.ts');
    setup.setStatus(['external.ts']);
    setup.wiring.onToolResult(
      { toolName: 'edit', isError: false, input: { path: 'a.ts' } },
      setup.ctx,
    );
    setup.wiring.onToolResult(
      { toolName: 'write', isError: false, input: { path: 'deleted.ts' } },
      setup.ctx,
    );
    setup.wiring.onToolResult(
      { toolName: 'edit', isError: false, input: { path: 'ignored.ts' } },
      setup.ctx,
    );

    await setup.wiring.onTurnEnd(turnEnd(), setup.ctx);
    expect(lintCalls(setup).at(-1)?.args).toContain(a);
    expect(lintCalls(setup).at(-1)?.args).not.toContain(deleted);
    expect(
      lintCalls(setup)
        .at(-1)
        ?.args.some((arg) => arg.endsWith('ignored.ts')),
    ).toBe(false);
    setup.setToolResult('oxlint', { code: 1, stdout: 'final violation', stderr: '' });
    await setup.wiring.onAgentEnd(agentEnd(), setup.ctx);
    const finalContent = setup.sent[0]?.content ?? '';
    expect(finalContent).toContain('a.ts');
    expect(finalContent).not.toContain('deleted.ts');
    expect(finalContent).not.toContain('ignored.ts');
    setup.setToolResult('oxlint', { code: 0, stdout: '', stderr: '' });
    expect(setup.notified.some((note) => note.message.includes('git could not list changes'))).toBe(
      false,
    );

    setup.wiring.onAgentSettled(setup.ctx);
    setup.wiring.onAgentSettled(setup.ctx);
    const limitation = setup.notified.filter((note) =>
      note.message.includes('git could not list changes'),
    );
    expect(limitation).toHaveLength(1);
    expect(limitation[0]?.message).toContain(
      'early checks only see files changed through edit and write',
    );
    expect(limitation[0]?.message).toContain('The final check and the commit hook still run.');

    setup.wiring.onInput('interactive');
    await setup.wiring.onAgentStart(setup.ctx);
    await setup.wiring.onAgentEnd(agentEnd(), setup.ctx);
    setup.wiring.onAgentSettled(setup.ctx);
    expect(
      setup.notified.filter((note) => note.message.includes('git could not list changes')),
    ).toHaveLength(2);
  });

  it('UI なしで Git の変更一覧を取得できない → 制限の通知を出さない', async () => {
    const setup = wiringSetup();
    const ctx = { ...setup.ctx, hasUI: false };
    setup.breakGit();
    await setup.wiring.onAgentStart(ctx);
    setup.file('a.ts');
    setup.setStatus(['a.ts']);
    setup.wiring.onToolResult({ toolName: 'edit', isError: false, input: { path: 'a.ts' } }, ctx);
    await setup.wiring.onTurnEnd(turnEnd(), ctx);
    await setup.wiring.onAgentEnd(agentEnd(), ctx);
    setup.wiring.onAgentSettled(ctx);

    expect(setup.notified).toEqual([]);
  });
});

describe('修正依頼と再試行の制御', () => {
  it('最終検査で違反 → 対象と検査名・試行回数・出力を followUp で示し、次の合格で回数を戻す', async () => {
    const setup = wiringSetup();
    await setup.wiring.onAgentStart(setup.ctx);
    setup.file('a.ts');
    setup.setStatus(['a.ts']);
    setup.setToolResult('oxlint', { code: 1, stdout: 'lint-out', stderr: 'lint-err' });
    setup.wiring.onToolResult(
      { toolName: 'edit', isError: false, input: { path: 'a.ts' } },
      setup.ctx,
    );

    await setup.wiring.onAgentEnd(agentEnd(), setup.ctx);

    expect(setup.sent).toHaveLength(1);
    const message = setup.sent[0];
    expect(message?.attempt).toBe(1);
    expect(message?.triggerTurn).toBe(true);
    expect(message?.deliverAs).toBe('followUp');
    expect(message?.content).toContain('a.ts');
    expect(message?.content).toContain('### lint: FAILED');
    expect(message?.content).toContain('attempt 1/3');
    expect(message?.content).toContain('lint-out');
    expect(message?.content).toContain('lint-err');

    setup.setToolResult('oxlint', { code: 0, stdout: '', stderr: '' });
    await setup.wiring.onAgentStart(setup.ctx);
    setup.wiring.onToolResult(
      { toolName: 'edit', isError: false, input: { path: 'a.ts' } },
      setup.ctx,
    );
    await setup.wiring.onAgentEnd(agentEnd(), setup.ctx);
    expect(setup.sent).toHaveLength(1);
    expect(setup.notified.at(-1)?.message).toBe(
      'quality-gate: lint, suppression, git-check, typecheck passed',
    );

    setup.setToolResult('oxlint', { code: 1, stdout: 'again', stderr: '' });
    await setup.wiring.onAgentStart(setup.ctx);
    setup.wiring.onToolResult(
      { toolName: 'edit', isError: false, input: { path: 'a.ts' } },
      setup.ctx,
    );
    await setup.wiring.onAgentEnd(agentEnd(), setup.ctx);
    expect(setup.sent.map((sent) => sent.attempt)).toEqual([1, 1]);
  });

  it('自動修正段階だけが失敗 → 違反に数えず修正依頼も出さない', async () => {
    const setup = wiringSetup();
    await setup.wiring.onAgentStart(setup.ctx);
    setup.file('a.ts');
    setup.setStatus(['a.ts']);
    setup.setToolResults('oxlint', [
      { code: 1, stdout: 'fix failed', stderr: '' },
      { code: 0, stdout: '', stderr: '' },
    ]);
    setup.setToolResult('oxfmt', { code: 1, stdout: 'format failed', stderr: '' });
    setup.wiring.onToolResult(
      { toolName: 'edit', isError: false, input: { path: 'a.ts' } },
      setup.ctx,
    );

    await setup.wiring.onAgentEnd(agentEnd(), setup.ctx);

    expect(setup.sent).toEqual([]);
    expect(setup.notified.at(-1)?.message).toContain('passed');

    setup.setToolResult('oxlint', { code: 1, stdout: 'bad', stderr: '' });
    await setup.wiring.onAgentStart(setup.ctx);
    setup.wiring.onToolResult(
      { toolName: 'edit', isError: false, input: { path: 'a.ts' } },
      setup.ctx,
    );
    await setup.wiring.onAgentEnd(agentEnd(), setup.ctx);
    expect(setup.sent[0]?.attempt).toBe(1);
  });

  it('最終違反が 3 回続く → 打ち切り、次の利用者入力まで検査せず、再開時に古い対象を無条件に再検査しない', async () => {
    const setup = wiringSetup();
    await setup.wiring.onAgentStart(setup.ctx);
    setup.file('a.ts');
    setup.setStatus(['a.ts']);
    setup.setToolResult('oxlint', { code: 1, stdout: 'no-unused-vars', stderr: '' });
    await setup.wiring.onAgentStart(setup.ctx);
    setup.wiring.onToolResult(
      { toolName: 'edit', isError: false, input: { path: 'a.ts' } },
      setup.ctx,
    );
    await setup.wiring.onAgentEnd(agentEnd(), setup.ctx);
    await setup.wiring.onAgentStart(setup.ctx);
    setup.wiring.onToolResult(
      { toolName: 'edit', isError: false, input: { path: 'a.ts' } },
      setup.ctx,
    );
    await setup.wiring.onAgentEnd(agentEnd(), setup.ctx);
    await setup.wiring.onAgentStart(setup.ctx);
    setup.wiring.onToolResult(
      { toolName: 'edit', isError: false, input: { path: 'a.ts' } },
      setup.ctx,
    );
    await setup.wiring.onAgentEnd(agentEnd(), setup.ctx);

    expect(setup.sent.map((sent) => sent.attempt)).toEqual([1, 2, 3]);
    expect(setup.sent[2]?.content).toContain('Final attempt (3/3)');
    expect(setup.sent[2]?.content).toContain('This is the last automatic retry');
    expect(
      setup.notified.some((note) => note.message.includes('still failing after 3 attempts')),
    ).toBe(true);
    const scriptsAtLimit = setup.scripts().length;

    await setup.wiring.onAgentStart(setup.ctx);
    setup.wiring.onToolResult(
      { toolName: 'edit', isError: false, input: { path: 'a.ts' } },
      setup.ctx,
    );
    await setup.wiring.onAgentEnd(agentEnd(), setup.ctx);
    expect(setup.scripts().length).toBe(scriptsAtLimit);

    setup.wiring.onInput('extension');
    await setup.wiring.onAgentStart(setup.ctx);
    setup.wiring.onToolResult(
      { toolName: 'edit', isError: false, input: { path: 'a.ts' } },
      setup.ctx,
    );
    await setup.wiring.onAgentEnd(agentEnd(), setup.ctx);
    expect(setup.scripts().length).toBe(scriptsAtLimit);

    setup.wiring.onInput('interactive');
    await setup.wiring.onAgentStart(setup.ctx);
    await setup.wiring.onAgentEnd(agentEnd(), setup.ctx);
    expect(setup.scripts().length).toBe(scriptsAtLimit);

    await setup.wiring.onAgentStart(setup.ctx);
    setup.wiring.onToolResult(
      { toolName: 'edit', isError: false, input: { path: 'a.ts' } },
      setup.ctx,
    );
    await setup.wiring.onAgentEnd(agentEnd(), setup.ctx);
    expect(setup.sent.map((sent) => sent.attempt)).toEqual([1, 2, 3, 1]);
  });

  it('違反後の省略を挟み、変更なしの実行が終わる → 回数を保ち、未解決を一度だけ通知し、新しい変更を検査する', async () => {
    const setup = wiringSetup();
    await setup.wiring.onAgentStart(setup.ctx);
    setup.file('a.ts');
    setup.setStatus(['a.ts']);
    setup.setToolResult('tsc', { code: 1, stdout: 'type error', stderr: '' });
    setup.wiring.onToolResult(
      { toolName: 'edit', isError: false, input: { path: 'a.ts' } },
      setup.ctx,
    );
    await setup.wiring.onAgentEnd(agentEnd(), setup.ctx);
    expect(setup.sent.map((sent) => sent.attempt)).toEqual([1]);

    await setup.wiring.onAgentStart(setup.ctx);
    setup.file('a.png');
    setup.setStatus(['a.png']);
    setup.wiring.onToolResult(
      { toolName: 'write', isError: false, input: { path: 'a.png' } },
      setup.ctx,
    );
    await setup.wiring.onAgentEnd(agentEnd(), setup.ctx);
    expect(setup.sent).toHaveLength(1);

    await setup.wiring.onAgentStart(setup.ctx);
    setup.setStatus(['a.ts', 'a.png']);
    setup.wiring.onToolResult(
      { toolName: 'edit', isError: false, input: { path: 'a.ts' } },
      setup.ctx,
    );
    await setup.wiring.onAgentEnd(agentEnd(), setup.ctx);
    expect(setup.sent.map((sent) => sent.attempt)).toEqual([1, 2]);

    await setup.wiring.onAgentStart(setup.ctx);
    setup.setStatus([]);
    await setup.wiring.onAgentEnd(agentEnd(), setup.ctx);
    const unresolved = setup.notified.filter((note) =>
      note.message.includes('typecheck still failing'),
    );
    expect(unresolved).toHaveLength(1);

    await setup.wiring.onAgentStart(setup.ctx);
    await setup.wiring.onAgentEnd(agentEnd(), setup.ctx);
    expect(
      setup.notified.filter((note) => note.message.includes('typecheck still failing')),
    ).toHaveLength(1);

    await setup.wiring.onAgentStart(setup.ctx);
    setup.setStatus(['a.ts']);
    setup.wiring.onToolResult(
      { toolName: 'edit', isError: false, input: { path: 'a.ts' } },
      setup.ctx,
    );
    await setup.wiring.onAgentEnd(agentEnd(), setup.ctx);
    expect(setup.sent.map((sent) => sent.attempt)).toEqual([1, 2, 1]);
  });
});

describe('実行不能だけの最終検査', () => {
  it.each([
    { name: '中断される', result: { killed: true } },
    { name: '出力が切り詰められる', result: { truncated: true } },
  ])(
    '最終検査で検査が$name → COULD NOT RUN として修正を依頼せず、試行回数を消費しない',
    async ({ result }) => {
      const setup = wiringSetup();
      await setup.wiring.onAgentStart(setup.ctx);
      setup.file('a.ts');
      setup.setStatus(['a.ts']);
      setup.setToolResult('tsc', {
        code: 1,
        stdout: 'timed out',
        stderr: '',
        ...result,
      });
      setup.wiring.onToolResult(
        { toolName: 'edit', isError: false, input: { path: 'a.ts' } },
        setup.ctx,
      );

      await setup.wiring.onAgentEnd(agentEnd(), setup.ctx);

      expect(setup.sent).toHaveLength(1);
      const report = setup.sent[0];
      expect(report?.triggerTurn).toBe(false);
      expect(report?.deliverAs).toBeUndefined();
      expect(report?.content).toContain('typecheck');
      expect(report?.content).toContain('COULD NOT RUN');
      expect(report?.content).toContain('timed out');
      expect(report?.content).not.toContain('Fix the');
      expect(report?.content).not.toMatch(/\d+\/\d+/u);
      expect(setup.notified).toEqual([]);

      setup.setToolResult('tsc', { code: 0, stdout: '', stderr: '' });
      setup.setToolResult('oxlint', { code: 1, stdout: 'violation', stderr: '' });
      await setup.wiring.onAgentStart(setup.ctx);
      setup.wiring.onToolResult(
        { toolName: 'edit', isError: false, input: { path: 'a.ts' } },
        setup.ctx,
      );
      await setup.wiring.onAgentEnd(agentEnd(), setup.ctx);
      expect(setup.sent.map((sent) => sent.attempt)).toEqual([undefined, 1]);
    },
  );

  it('実行不能だけを報告した後の変更なしターン → 未解決通知に前回の違反が残り、実行不能の検査は含まれない', async () => {
    const setup = wiringSetup();
    await setup.wiring.onAgentStart(setup.ctx);
    setup.file('a.ts');
    setup.setStatus(['a.ts']);
    setup.wiring.onToolResult(
      { toolName: 'edit', isError: false, input: { path: 'a.ts' } },
      setup.ctx,
    );
    setup.setToolResult('oxlint', { code: 1, stdout: 'no-unused-vars', stderr: '' });
    await setup.wiring.onAgentEnd(agentEnd(), setup.ctx);

    setup.setToolResult('oxlint', { code: 0, stdout: '', stderr: '' });
    setup.setToolResult('tsc', {
      code: 1,
      stdout: 'timed out',
      stderr: '',
      killed: true,
    });
    setup.wiring.onToolResult(
      { toolName: 'edit', isError: false, input: { path: 'a.ts' } },
      setup.ctx,
    );
    await setup.wiring.onAgentEnd(agentEnd(), setup.ctx);
    expect(setup.sent).toHaveLength(2);
    expect(setup.sent[1]?.triggerTurn).toBe(false);
    expect(setup.sent[1]?.content).toContain('COULD NOT RUN');

    await setup.wiring.onAgentStart(setup.ctx);
    setup.setStatus([]);
    await setup.wiring.onAgentEnd(agentEnd(), setup.ctx);
    const unresolved = setup.notified.find((note) => note.message.includes('still failing'));
    expect(unresolved?.message).toContain('lint');
    expect(unresolved?.message).not.toContain('typecheck');
  });

  it.each([
    { name: 'UIあり', hasUI: true },
    { name: 'UIなし', hasUI: false },
  ])(
    '違反で 1 回修正を依頼した後、最終検査で違反がなく実行不能が残る（$name） → COULD NOT RUN を報告し、次の違反は 2 回目になる',
    async ({ hasUI }) => {
      const setup = wiringSetup();
      const ctx = { ...setup.ctx, hasUI };
      await setup.wiring.onAgentStart(ctx);
      setup.file('a.ts');
      setup.setStatus(['a.ts']);
      setup.wiring.onToolResult({ toolName: 'edit', isError: false, input: { path: 'a.ts' } }, ctx);
      setup.setToolResult('oxlint', { code: 1, stdout: 'a.ts:1:1 no-unused-vars', stderr: '' });
      await setup.wiring.onAgentEnd(agentEnd(), ctx);
      expect(setup.sent.map((message) => message.attempt)).toEqual([1]);

      setup.setToolResult('oxlint', { code: 0, stdout: '', stderr: '' });
      setup.setToolResult('tsc', {
        code: 1,
        stdout: 'timed out',
        stderr: '',
        killed: true,
      });
      setup.wiring.onToolResult({ toolName: 'edit', isError: false, input: { path: 'a.ts' } }, ctx);
      await setup.wiring.onAgentEnd(agentEnd(), ctx);
      expect(setup.sent).toHaveLength(2);
      const report = setup.sent[1];
      expect(report?.triggerTurn).toBe(false);
      expect(report?.deliverAs).toBeUndefined();
      expect(report?.content).toContain('typecheck');
      expect(report?.content).toContain('COULD NOT RUN');
      expect(report?.content).not.toMatch(/\d+\/\d+/u);
      expect(report?.content).not.toContain('Fix the');
      expect(setup.notified).toEqual([]);

      setup.setToolResult('tsc', { code: 0, stdout: '', stderr: '' });
      setup.setToolResult('oxlint', { code: 1, stdout: 'a.ts:1:1 no-unused-vars', stderr: '' });
      setup.wiring.onToolResult({ toolName: 'edit', isError: false, input: { path: 'a.ts' } }, ctx);
      await setup.wiring.onAgentEnd(agentEnd(), ctx);
      expect(setup.sent.map((message) => message.attempt)).toEqual([1, undefined, 2]);
      expect(setup.sent[2]?.triggerTurn).toBe(true);
      expect(setup.sent[2]?.deliverAs).toBe('followUp');
    },
  );

  it('最終検査で違反と実行不能が混在 → 違反だけに修正を求め、変更なしの未解決通知も違反だけにする', async () => {
    const setup = wiringSetup();
    await setup.wiring.onAgentStart(setup.ctx);
    setup.file('a.ts');
    setup.setStatus(['a.ts']);
    setup.setToolResult('oxlint', { code: 1, stdout: 'no-unused-vars', stderr: '' });
    setup.setToolResult('tsc', {
      code: 1,
      stdout: 'timed out',
      stderr: '',
      killed: true,
    });
    setup.wiring.onToolResult(
      { toolName: 'edit', isError: false, input: { path: 'a.ts' } },
      setup.ctx,
    );

    await setup.wiring.onAgentEnd(agentEnd(), setup.ctx);

    expect(setup.sent).toHaveLength(1);
    const message = setup.sent[0];
    expect(message?.triggerTurn).toBe(true);
    expect(message?.content).toContain('lint');
    expect(message?.content).toContain('FAILED');
    expect(message?.content).toContain('typecheck');
    expect(message?.content).toContain('COULD NOT RUN');
    expect(message?.content).toContain('Fix the violations reported above.');
    expect(message?.content).toContain('COULD NOT RUN (typecheck)');
    expect(message?.content).not.toContain('Fix the problems');

    await setup.wiring.onAgentStart(setup.ctx);
    setup.setStatus([]);
    await setup.wiring.onAgentEnd(agentEnd(), setup.ctx);
    const unresolved = setup.notified.find((note) => note.message.includes('still failing'));
    expect(unresolved?.message).toContain('lint');
    expect(unresolved?.message).not.toContain('typecheck');
  });
});
