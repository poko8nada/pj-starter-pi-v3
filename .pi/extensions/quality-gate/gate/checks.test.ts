/**
 * 早期検査の対象と結果の分類を、検査の実行越しに確かめる。
 *
 * 分類は `exec` の戻り値の `killed` と `truncated` で決まるため、偽の `exec` にその印を渡して確かめる。
 * `pnpm` と `git` は起動しない。前提は `checks.fixture.ts` の `checksSetup()` が組み立てる。
 */

import { describe, expect, it } from 'vitest';
import { checksSetup } from '../checks.fixture.ts';
import { runEarlyChecks } from './checks.ts';

describe('runEarlyChecks', () => {
  it('(error) 診断を返さずに中断された → 実行失敗に分類される', async () => {
    const setup = checksSetup();
    const file = setup.tsFile('a.ts');
    setup.fake.setScriptResult('lint', { code: 143, stdout: '', stderr: '', killed: true });

    const run = await runEarlyChecks(setup.fake.pi, { cwd: setup.dir }, [file]);

    expect(run.outcomes.map((outcome) => [outcome.label, outcome.status])).toEqual([
      ['lint', 'interrupted'],
      ['typecheck', 'passed'],
    ]);
  });

  it('(boundary) 出力が上限を超えて切り詰められた → 実行失敗に分類される', async () => {
    const setup = checksSetup();
    const file = setup.tsFile('a.ts');
    setup.fake.setScriptResult('typecheck:staged', {
      code: 2,
      stdout: '',
      stderr: '',
      truncated: true,
    });

    const run = await runEarlyChecks(setup.fake.pi, { cwd: setup.dir }, [file]);

    expect(run.outcomes.map((outcome) => [outcome.label, outcome.status])).toEqual([
      ['lint', 'passed'],
      ['typecheck', 'interrupted'],
    ]);
  });

  it('(happy) 自動修正を伴う検査がある → 早期検査は lint と型チェックだけを実行する', async () => {
    const setup = checksSetup();
    const file = setup.tsFile('a.ts');

    await runEarlyChecks(setup.fake.pi, { cwd: setup.dir }, [file]);

    const scripts = setup.fake.calls
      .filter((call) => call.command === 'pnpm')
      .map((call) => call.args[1]);
    expect(scripts).toEqual(['lint', 'typecheck:staged']);
  });
});
