/**
 * 品質ゲートの I/O を持つ単体テストを、機能の入口の位置で確かめる。
 *
 * `runChecks` は一時ディレクトリの実ファイルと偽の `exec`・`git` で、`fingerprint` は実ファイルの stat で確かめる。
 * pnpm と git は起動しない。偽の `exec` の command と args、偽の `git` の args を記録し、戻り値はテストが決める。
 * 前提は `checks.fixture.ts` の `checksSetup()` が組み立てる。
 *
 * 配線（`turn_end` と `agent_end` と `agent_settled`）は、`wiring.fixture.ts` の `wiringSetup()` が組み立てる
 * 偽の `pi` と実ファイルで確かめる。`git status` がいつ何を答えるかをテストが決め、ターンをまたいだ比較を再現する。
 */

import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SessionBoundaryDraft } from '@earendil-works/pi-coding-agent';
import { describe, expect, it } from 'vitest';
import { tempDir } from '../../../test/temp-dir.fixture.ts';
import { checksSetup } from './checks.fixture.ts';
import { runChecks } from './gate/checks.ts';
import { fingerprint } from './gate/targets.ts';
import { agentEnd, turnEnd, wiringSetup } from './wiring.fixture.ts';

const GIT_FAILURES: readonly ('status' | 'root')[] = ['status', 'root'];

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
    expect(labels).toEqual(['lint', 'suppression', 'git-check', 'typecheck']);
    const expectedOutput = `${stdout}\n${stderr}`;
    expect(run.outcomes.map((outcome) => outcome.status)).toEqual([
      'violated',
      'violated',
      'violated',
      'violated',
    ]);
    expect(run.outcomes.map((outcome) => outcome.output)).toEqual([
      expectedOutput,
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
    expect(labels).toEqual(['lint', 'suppression', 'git-check', 'typecheck']);
    expect(run.outcomes.map((outcome) => outcome.status)).toEqual([
      'passed',
      'passed',
      'passed',
      'passed',
    ]);
  });
});

describe('fingerprint', () => {
  it('(happy) 存在しないパスを含む一覧で再編集 → 実在ファイルの変更だけを記録する', () => {
    const missing = join(tempDir(), 'nope-quality-gate');
    const file = join(tempDir(), 'a.txt');
    writeFileSync(file, 'x\n');

    const before = fingerprint([missing, file]);
    writeFileSync(file, 'longer content\n');
    const after = fingerprint([missing, file]);

    expect([...before.keys()]).toEqual([file]);
    expect([...after.keys()]).toEqual([file]);
    expect(after.get(file)).not.toBe(before.get(file));
  });

  it('(empty) すべて存在しないパス → 空', () => {
    const missing = join(tempDir(), 'nope-quality-gate');

    expect(fingerprint([missing])).toEqual(new Map());
  });
});

describe('早期検査の配線', () => {
  it('(happy) 変更検出の Git 呼び出し → インデックスを更新しない引数で status とルート取得を実行する', async () => {
    const setup = wiringSetup();

    await setup.wiring.onAgentStart(setup.ctx);

    const gitCalls = setup.calls.filter((call) => call.command === 'git');
    expect(gitCalls.map((call) => call.args)).toEqual([
      ['--no-optional-locks', 'status', '--porcelain', '-z', '-uall'],
      ['rev-parse', '--show-toplevel'],
    ]);
  });

  it('(happy) Git 差分とツールの編集記録が異なる → 早期検査に両方の対象が届く', async () => {
    const setup = wiringSetup();
    await setup.wiring.onAgentStart(setup.ctx);
    const a = setup.file('a.ts');
    const b = setup.file('b.ts');
    const c = setup.file('c.ts');
    // a は Git の差分だけに、b と c は編集と書き込みの記録だけに現れる
    setup.setStatus(['a.ts']);
    setup.wiring.onToolResult(
      { toolName: 'edit', isError: false, input: { path: 'b.ts' } },
      setup.ctx,
    );
    setup.wiring.onToolResult(
      { toolName: 'write', isError: false, input: { path: 'c.ts' } },
      setup.ctx,
    );

    await setup.wiring.onTurnEnd(turnEnd(), setup.ctx);

    const lint = setup.calls.filter((call) => call.command === 'pnpm' && call.args[1] === 'lint');
    const typecheck = setup.calls.filter(
      (call) => call.command === 'pnpm' && call.args[1] === 'typecheck:staged',
    );
    expect(lint).toHaveLength(1);
    expect(typecheck).toHaveLength(1);
    for (const path of [a, b, c]) {
      expect(lint[0]?.args).toContain(path);
      expect(typecheck[0]?.args).toContain(path);
    }
  });

  it('(error) 早期検査が違反を返す → 追加の起動要求ではなく、次の呼び出しに渡す entries で返す', async () => {
    const setup = wiringSetup();
    await setup.wiring.onAgentStart(setup.ctx);
    setup.file('a.ts');
    setup.setStatus(['a.ts']);
    setup.setScript('lint', { code: 1, stdout: 'a.ts:1:1 no-unused-vars', stderr: '' });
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
    expect(entry.content).toContain('no-unused-vars');
    expect(result?.continue).toBeUndefined();
    expect(setup.sent).toEqual([]);
  });

  it('(happy) 前のターンで変更済みのファイルがある → 次のターンは新しく作ったファイルだけを渡す', async () => {
    const setup = wiringSetup();
    await setup.wiring.onAgentStart(setup.ctx);
    setup.file('a.ts');
    setup.setStatus(['a.ts']);
    setup.wiring.onToolResult(
      { toolName: 'edit', isError: false, input: { path: 'a.ts' } },
      setup.ctx,
    );
    await setup.wiring.onTurnEnd(turnEnd(), setup.ctx);

    const b = setup.file('b.ts');
    setup.setStatus(['a.ts', 'b.ts']);
    await setup.wiring.onTurnEnd(turnEnd(), setup.ctx);

    const typechecks = setup.calls.filter(
      (call) => call.command === 'pnpm' && call.args[1] === 'typecheck:staged',
    );
    expect(typechecks).toHaveLength(2);
    const last = typechecks.at(-1)?.args ?? [];
    expect(last).toContain(b);
    expect(last).not.toContain(join(setup.dir, 'a.ts'));
  });

  it('(error) git が答えられない → 検出範囲の制約は作業全体の終了時に 1 回だけ知らせる', async () => {
    const setup = wiringSetup();
    setup.breakGit();
    await setup.wiring.onAgentStart(setup.ctx);
    setup.file('a.ts');
    setup.setScript('lint', { code: 1, stdout: 'boom', stderr: '' });
    setup.wiring.onToolResult(
      { toolName: 'edit', isError: false, input: { path: 'a.ts' } },
      setup.ctx,
    );
    await setup.wiring.onTurnEnd(turnEnd(), setup.ctx);
    await setup.wiring.onAgentEnd(agentEnd(), setup.ctx);
    const beforeSettle = setup.notified.filter((note) =>
      note.message.includes('git could not list changes'),
    );

    await setup.wiring.onAgentStart(setup.ctx);
    await setup.wiring.onTurnEnd(turnEnd(), setup.ctx);
    await setup.wiring.onAgentEnd(agentEnd(), setup.ctx);
    setup.wiring.onAgentSettled(setup.ctx);

    const afterSettle = setup.notified.filter((note) =>
      note.message.includes('git could not list changes'),
    );
    expect(beforeSettle).toHaveLength(0);
    expect(afterSettle).toHaveLength(1);
    expect(afterSettle[0]?.message).toContain(
      'early checks only see files changed through edit and write',
    );
    expect(afterSettle[0]?.message).toContain('The final check and the commit hook still run.');
  });

  it.each(GIT_FAILURES)(
    '(error) %s の取得に失敗する → 編集記録から特定したファイルが早期検査に渡る',
    async (failure) => {
      const setup = wiringSetup();
      setup.breakGit(failure);
      await setup.wiring.onAgentStart(setup.ctx);
      const file = setup.file('a.ts');
      setup.setStatus(['a.ts']);
      setup.wiring.onToolResult(
        { toolName: 'edit', isError: false, input: { path: 'a.ts' } },
        setup.ctx,
      );

      await setup.wiring.onTurnEnd(turnEnd(), setup.ctx);

      const typechecks = setup.calls.filter(
        (call) => call.command === 'pnpm' && call.args[1] === 'typecheck:staged',
      );
      expect(typechecks).toHaveLength(1);
      expect(typechecks[0]?.args).toContain(file);
      setup.wiring.onAgentSettled(setup.ctx);
      expect(
        setup.notified.some((note) => note.message.includes('git could not list changes')),
      ).toBe(true);
    },
  );

  it('(happy) 早期検査後のコミットで差分が消える → 編集したファイルが最終検査に渡る', async () => {
    const setup = wiringSetup();
    await setup.wiring.onAgentStart(setup.ctx);
    const a = setup.file('a.ts');
    setup.setStatus(['a.ts']);
    setup.wiring.onToolResult(
      { toolName: 'edit', isError: false, input: { path: 'a.ts' } },
      setup.ctx,
    );
    await setup.wiring.onTurnEnd(turnEnd(), setup.ctx);

    // 途中のコミットで Git の差分からは消える。ファイルは残っている
    const afterTurn = setup.calls.length;
    setup.setStatus([]);
    await setup.wiring.onAgentEnd(agentEnd(), setup.ctx);

    expect(setup.scripts()).toEqual([
      'lint',
      'typecheck:staged',
      'lint:fix',
      'format',
      'lint',
      'suppression-check',
      'git-check',
      'typecheck:staged',
    ]);
    const early = setup.calls.slice(0, afterTurn).filter((call) => call.command === 'pnpm');
    expect(early.some((call) => call.args[1] === 'git-check')).toBe(false);
    const finals = setup.calls.slice(afterTurn).filter((call) => call.command === 'pnpm');
    expect(finals).toHaveLength(6);
    for (const call of finals) {
      expect(call.args).toContain(a);
    }
    const gitChecks = finals.filter((call) => call.args[1] === 'git-check');
    expect(gitChecks).toHaveLength(1);
    expect(gitChecks[0]?.args).toContain(a);
  });
});

describe('修正依頼の上限と中断', () => {
  it('(boundary) 編集と検査失敗が続く → 修正依頼は 3 回で止まり、ユーザー入力で再開する', async () => {
    const setup = wiringSetup();
    await setup.wiring.onAgentStart(setup.ctx);
    setup.file('a.ts');
    setup.setStatus(['a.ts']);
    setup.setScript('lint', { code: 1, stdout: 'a.ts:1:1 no-unused-vars', stderr: '' });

    // 検査対象を編集して、作業を 1 回終える
    const work = async (): Promise<void> => {
      setup.wiring.onToolResult(
        { toolName: 'edit', isError: false, input: { path: 'a.ts' } },
        setup.ctx,
      );
      await setup.wiring.onAgentEnd(agentEnd(), setup.ctx);
    };

    await work();
    setup.wiring.onInput('extension');
    await work();
    setup.wiring.onInput('extension');
    await work();
    // 上限に達した後は、拡張からの入力では再開しない
    setup.wiring.onInput('extension');
    await work();
    // ユーザーが新しく入力すると、また 1 回目から動く
    setup.wiring.onInput('interactive');
    await work();

    expect(setup.sent.map((followUp) => followUp.attempt)).toEqual([1, 2, 3, 1]);
  });

  it('(error) 編集後にユーザーが中断 → 最終検査の処理を開始しない', async () => {
    const setup = wiringSetup();
    await setup.wiring.onAgentStart(setup.ctx);
    setup.file('a.ts');
    setup.setStatus(['a.ts']);
    setup.setScript('lint', { code: 1, stdout: 'a.ts:1:1 no-unused-vars', stderr: '' });
    setup.wiring.onToolResult(
      { toolName: 'edit', isError: false, input: { path: 'a.ts' } },
      setup.ctx,
    );

    await setup.wiring.onAgentEnd(agentEnd('aborted'), setup.ctx);

    expect(setup.scripts()).toEqual([]);
    expect(setup.sent).toEqual([]);
  });
});
