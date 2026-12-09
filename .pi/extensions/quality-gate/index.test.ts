/**
 * 品質ゲートの I/O を持つ単体テストを、機能の入口の位置で確かめる。
 *
 * `runChecks` は一時ディレクトリの実ファイルと偽の `exec` で、`fingerprint` は実ファイルの stat で確かめる。
 * pnpm と git は起動しない。`exec` に渡された command と args を記録し、戻り値はテストが決める。
 * 前提は `checks.fixture.ts` の `checksSetup()` が組み立てる。
 */

import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { tempDir } from '../../../test/temp-dir.ts';
import { checksSetup } from './checks.fixture.ts';
import { runChecks } from './gate/checks.ts';
import { fingerprint } from './gate/targets.ts';

describe('prepareTargets（runChecks 越しに見る）', () => {
  it('(happy) 削除済みの対象 → 検査から外れ、skipped に入る', async () => {
    const setup = checksSetup();
    const live = setup.tsFile('live.ts');
    const dead = join(setup.dir, 'deleted.ts');

    const run = await runChecks(setup.fake.pi, { cwd: setup.dir }, [live, dead]);

    expect(setup.fake.calls.map((call) => call.args)).toContainEqual(['check-ignore', '--', live]);
    expect(run.skipped).toEqual([dead]);
    const typecheck = setup.fake.calls.find((call) => call.args.includes('typecheck:staged'));
    expect(typecheck?.args).toContain(live);
    expect(typecheck?.args).not.toContain(dead);
  });

  it('(empty) すべて削除済みの対象 → git を実行せず、すべて skipped に入る', async () => {
    const setup = checksSetup();
    const targets = [join(setup.dir, 'a.ts'), join(setup.dir, 'b.ts')];

    const run = await runChecks(setup.fake.pi, { cwd: setup.dir }, targets);

    expect(setup.fake.calls.map((call) => call.command)).not.toContain('git');
    expect(run.skipped).toEqual(targets);
  });

  it('(happy) git が無視した対象 → skipped に入り、検査に渡らない', async () => {
    const setup = checksSetup();
    const src = setup.tsFile('src.ts');
    const dist = setup.tsFile('dist.ts');
    setup.fake.setCheckIgnoreCode(0);
    setup.fake.setIgnoredStdout(`${dist}\n`);

    const run = await runChecks(setup.fake.pi, { cwd: setup.dir }, [src, dist]);

    expect(run.skipped).toEqual([dist]);
    const typecheck = setup.fake.calls.find((call) => call.args.includes('typecheck:staged'));
    expect(typecheck?.args).toContain(src);
    expect(typecheck?.args).not.toContain(dist);
  });

  it('(error) git が 0 以外を返した → 無視されたファイルなしとして除外しない', async () => {
    const setup = checksSetup();
    const file = setup.tsFile('a.ts');
    setup.fake.setCheckIgnoreCode(1);
    setup.fake.setIgnoredStdout(`${file}\n`);

    const run = await runChecks(setup.fake.pi, { cwd: setup.dir }, [file]);

    expect(run.skipped).toEqual([]);
    const typecheck = setup.fake.calls.find((call) => call.args.includes('typecheck:staged'));
    expect(typecheck?.args).toContain(file);
  });
});

describe('runCheck（runChecks 越しに見る）', () => {
  it('(boundary) 対象の拡張子がどれにも合わない → その検査を実行しない', async () => {
    const setup = checksSetup();
    const png = join(setup.dir, 'a.png');
    writeFileSync(png, 'x\n');

    const run = await runChecks(setup.fake.pi, { cwd: setup.dir }, [png]);

    expect(run.outcomes.map((outcome) => outcome.label)).toEqual(['typecheck']);
  });

  it('(error) pnpm が失敗 → violated と stdout と stderr を改行でつなぐ', async () => {
    const setup = checksSetup();
    const file = setup.tsFile('a.ts');
    const stdout = 'fail-out';
    const stderr = 'fail-err';
    setup.fake.setAllPnpm({ code: 2, stdout, stderr });

    const run = await runChecks(setup.fake.pi, { cwd: setup.dir }, [file]);

    const labels = run.outcomes.map((outcome) => outcome.label);
    expect(labels).toEqual(['lint', 'suppression', 'typecheck']);
    const expectedOutput = `${stdout}\n${stderr}`;
    expect(run.outcomes.map((outcome) => outcome.status)).toEqual([
      'violated',
      'violated',
      'violated',
    ]);
    expect(run.outcomes.map((outcome) => outcome.output)).toEqual([
      expectedOutput,
      expectedOutput,
      expectedOutput,
    ]);
  });
});

describe('runChecks（2 フェーズ）', () => {
  it('(boundary) fix フェーズだけが失敗 → verify フェーズの結果は失敗しない', async () => {
    const setup = checksSetup();
    const file = setup.tsFile('a.ts');
    const fixFailure = { code: 1, stdout: 'fix-out', stderr: 'fix-err' };
    setup.fake.setScriptResult('lint:fix', fixFailure);
    setup.fake.setScriptResult('format', fixFailure);

    const run = await runChecks(setup.fake.pi, { cwd: setup.dir }, [file]);

    const labels = run.outcomes.map((outcome) => outcome.label);
    expect(labels).toEqual(['lint', 'suppression', 'typecheck']);
    expect(run.outcomes.map((outcome) => outcome.status)).toEqual(['passed', 'passed', 'passed']);
  });
});

describe('fingerprint', () => {
  it('(happy) 存在するファイルと存在しないパス → 存在するファイルだけを持つ', () => {
    const missing = join(tempDir(), 'nope-quality-gate');
    const file = join(tempDir(), 'a.txt');
    writeFileSync(file, 'x');

    const prints = fingerprint([missing, file]);

    expect([...prints.keys()]).toEqual([file]);
  });

  it('(empty) すべて存在しないパス → 空', () => {
    const missing = join(tempDir(), 'nope-quality-gate');

    expect(fingerprint([missing])).toEqual(new Map());
  });
});
