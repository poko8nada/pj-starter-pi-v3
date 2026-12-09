/**
 * 品質ゲートの I/O を持つ単体テストを、機能の入口の位置で確かめる。
 *
 * `runChecks` は一時ディレクトリの実ファイルと偽の `exec` で、`fingerprint` は実ファイルの stat で確かめる。
 * pnpm と git は起動しない。`exec` に渡された command と args を記録し、戻り値はテストが決める。
 * 前提は `checks.fixture.ts` の `checksSetup()` が組み立てる。
 *
 * 配線（`turn_end` と `agent_end` と `agent_settled`）は、偽の `pi` と実ファイルで確かめる。
 * `git status` がいつ何を答えるかをテストが決め、ターンをまたいだ比較を再現する。
 */

import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ExecResult, SessionBoundaryDraft } from '@earendil-works/pi-coding-agent';
import { describe, expect, it } from 'vitest';
import { tempDir } from '../../../test/temp-dir.ts';
import { checksSetup } from './checks.fixture.ts';
import { runChecks } from './gate/checks.ts';
import { fingerprint } from './gate/targets.ts';
import {
  createQualityGateWiring,
  type AgentEndInput,
  type GateCtx,
  type GatePort,
  type GateWiring,
  type TurnEndInput,
} from './index.ts';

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

/** 検査の結果を決めるための値である。 */
interface ScriptResult {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

/** 1 回の `exec` 呼び出しである。 */
interface ExecCall {
  readonly command: string;
  readonly args: readonly string[];
}

type SentMessage = Parameters<GatePort['sendMessage']>[0];

interface WiringSetup {
  readonly wiring: GateWiring;
  readonly ctx: GateCtx;
  /** 一時ディレクトリの絶対パスである。`git status` はここからの相対パスで答える。 */
  readonly dir: string;
  /** 実ファイルを作り、絶対パスを返す。 */
  readonly file: (name: string) => string;
  /** `git status` が答えるパスを決める。 */
  readonly setStatus: (paths: readonly string[]) => void;
  /** git を答えられなくする。 */
  readonly breakGit: () => void;
  /** スクリプトごとの結果を決める。 */
  readonly setScript: (script: string, result: ScriptResult) => void;
  readonly calls: readonly ExecCall[];
  /** pnpm で実行したスクリプトの名前を呼んだ順に返す。 */
  readonly scripts: () => string[];
  readonly notified: { readonly message: string; readonly type: string | undefined }[];
  /** `sendMessage` に渡したメッセージである。 */
  readonly sent: readonly SentMessage[];
}

/** `exec` の戻り値を作る。 */
function execResult(code: number, stdout = '', stderr = ''): ExecResult {
  return { code, stdout, stderr, killed: false, truncated: false };
}

/**
 * 配線の前提を組み立てる。
 *
 * 一時ディレクトリの実ファイルを使うのは、フィンガープリントが stat を見るためである。
 * `git` と `pnpm` は起動せず、`exec` に渡された command と args を記録して、戻り値をテストが決める。
 */
function wiringSetup(): WiringSetup {
  const dir = tempDir();
  const calls: ExecCall[] = [];
  const notified: { message: string; type: string | undefined }[] = [];
  const sent: SentMessage[] = [];
  const overrides = new Map<string, ScriptResult>();
  let status = '';
  let gitBroken = false;

  const pi: GatePort = {
    exec: (command, args) => {
      calls.push({ command, args });
      if (command !== 'git') {
        const result = overrides.get(args[1] ?? '') ?? { code: 0, stdout: '', stderr: '' };
        return Promise.resolve(execResult(result.code, result.stdout, result.stderr));
      }
      if (gitBroken) {
        return Promise.resolve(execResult(1, '', 'not a git repository'));
      }
      if (args.includes('status')) {
        return Promise.resolve(execResult(0, status));
      }
      if (args.includes('rev-parse')) {
        return Promise.resolve(execResult(0, `${dir}\n`));
      }
      // check-ignore は「無視されたファイルなし」を返す。
      return Promise.resolve(execResult(1));
    },
    sendMessage: (message) => {
      sent.push(message);
    },
  };

  const wiring = createQualityGateWiring(pi);
  const ctx: GateCtx = {
    cwd: dir,
    hasUI: true,
    ui: {
      notify: (message, type) => {
        notified.push({ message, type });
      },
    },
  };

  return {
    wiring,
    ctx,
    dir,
    file: (name) => {
      const path = join(dir, name);
      writeFileSync(path, 'x\n');
      return path;
    },
    setStatus: (paths) => {
      status = paths.map((path) => `?? ${path}\0`).join('');
    },
    breakGit: () => {
      gitBroken = true;
    },
    setScript: (script, result) => {
      overrides.set(script, result);
    },
    calls,
    scripts: () =>
      calls.filter((call) => call.command === 'pnpm').map((call) => call.args[1] ?? ''),
    notified,
    sent,
  };
}

/** 完了したターンの `turn_end` である。 */
function turnEnd(entries: readonly SessionBoundaryDraft[] = []): TurnEndInput {
  return { outcome: 'completed', entries };
}

/** モデルが普通に終えた `agent_end` である。 */
function agentEnd(): AgentEndInput {
  return { messages: [{ role: 'assistant', stopReason: 'stop' }] };
}

describe('早期検査の配線', () => {
  it('(happy) 同じ応答の複数のツールが別々のファイルを変える → lint と型チェックは各 1 回で両方を渡す', async () => {
    const setup = wiringSetup();
    await setup.wiring.onAgentStart(setup.ctx);
    const a = setup.file('a.ts');
    const b = setup.file('b.ts');
    setup.setStatus(['a.ts', 'b.ts']);
    setup.wiring.onToolResult(
      { toolName: 'edit', isError: false, input: { path: 'a.ts' } },
      setup.ctx,
    );
    setup.wiring.onToolResult(
      { toolName: 'write', isError: false, input: { path: 'b.ts' } },
      setup.ctx,
    );

    await setup.wiring.onTurnEnd(turnEnd(), setup.ctx);

    const lint = setup.calls.filter((call) => call.command === 'pnpm' && call.args[1] === 'lint');
    const typecheck = setup.calls.filter(
      (call) => call.command === 'pnpm' && call.args[1] === 'typecheck:staged',
    );
    expect(lint).toHaveLength(1);
    expect(typecheck).toHaveLength(1);
    expect(lint[0]?.args).toContain(a);
    expect(lint[0]?.args).toContain(b);
    expect(typecheck[0]?.args).toContain(a);
    expect(typecheck[0]?.args).toContain(b);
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

    const result = await setup.wiring.onTurnEnd(turnEnd(), setup.ctx);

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
  });

  it('(happy) 早期検査を通ったファイル → 最終検査は自動修正から検証までの順で実行する', async () => {
    const setup = wiringSetup();
    await setup.wiring.onAgentStart(setup.ctx);
    setup.file('a.ts');
    setup.setStatus(['a.ts']);
    setup.wiring.onToolResult(
      { toolName: 'edit', isError: false, input: { path: 'a.ts' } },
      setup.ctx,
    );
    await setup.wiring.onTurnEnd(turnEnd(), setup.ctx);

    await setup.wiring.onAgentEnd(agentEnd(), setup.ctx);

    expect(setup.scripts()).toEqual([
      'lint',
      'typecheck:staged',
      'lint:fix',
      'format',
      'lint',
      'suppression-check',
      'typecheck:staged',
    ]);
  });
});
