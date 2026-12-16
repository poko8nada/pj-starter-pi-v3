import { spawnSync } from 'node:child_process';
import { closeSync, existsSync, openSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { gitEnv } from '../../../lib/git-env.mjs';
import { fakeRoot, writeFile } from '../../../test/scripts.fixture.ts';
import { createFakeGit } from '../../../test/fake-git.fixture.ts';
import { mutationGit, PARENT, type GitState } from './git.fixture.ts';
import { stubMutator } from './mutator.fixture.ts';
import { run, type WrapperIo } from './index.ts';
import { anIssueBody } from './issue.fixture.ts';

const ID = '261130_AAA_01';
const ARGS = ['--issue', ID];
const ISSUE = `issue/10wip/${ID}.md`;
const VERIFY = [...ARGS, '--verify'];
const REPORT = '.mutator/agent.json';

function agentJson(): string {
  return (
    JSON.stringify(
      {
        version: 1,
        score: 0,
        counts: { Survived: 1 },
        gaps: [
          {
            key: 'k1',
            file: 'lib/b.ts',
            line: 4,
            column: 1,
            original: 'true',
            replacement: 'false',
            coveredByCount: 0,
            gap: 'notDetected',
          },
        ],
        warnings: [],
        findings: [],
        scope: 'diff',
        comparison: 'unavailable',
      },
      null,
      2,
    ) + '\n'
  );
}

/** 隔離の代わりに fake の root で代役 mutator を起動する。 */
function fakeIsolate(): WrapperIo['isolate'] {
  return async ({ root, args, env, stdout, stderr }) => {
    await Promise.resolve();
    const result = spawnSync(join(root, 'node_modules', '.bin', 'mutator'), [...args], {
      cwd: root,
      env: gitEnv(env),
      stdio: ['ignore', stdout, stderr],
    });
    if (result.error !== undefined) {
      throw result.error;
    }
    return result.status ?? 1;
  };
}

/** 実行ファイルとの境界で引数と出力を確かめる。Git は偽物が返すだけで、書き込まない。 */
function setup(exitCode: number, stdout: string, state: GitState = {}): WrapperIo {
  const root = fakeRoot();
  writeFile(root, ISSUE, anIssueBody(['aaaaaaa', 'bbbbbbb']));
  const fake = mutationGit({ status: ` M ${ISSUE}\0`, ...state });
  stubMutator(root, exitCode, stdout);
  return {
    root,
    progressFd: process.stderr.fd,
    env: process.env,
    git: fake.git,
    isolate: fakeIsolate(),
  };
}

describe('mutation-check for an issue', () => {
  it('(happy) --help → 検査を実行せず使い方を案内する', async () => {
    expect(await run(['--help'], setup(0, agentJson()))).toEqual({ kind: 'help', exitCode: 0 });
  });

  it.each([['--help', ID], [ID], ['--other', ID], [...ARGS, '--help'], ['--issue', '']])(
    '(error) 不正な引数 %s → 正しい形式を示して停止する',
    async (...args) => {
      expect(await run(args, setup(0, agentJson()))).toMatchObject({
        kind: 'notRun',
        reason: expect.stringContaining('--issue <ID>'),
      });
    },
  );

  it('(error) 指定した issue がない → 名前を示して停止する', async () => {
    expect(await run(['--issue', '261130_AAA_02'], setup(0, agentJson()))).toMatchObject({
      kind: 'notRun',
      reason: 'no such issue: 261130_AAA_02',
    });
  });

  it('(error) 完了済みの issue を指定 → 検査の起動前に拒否する', async () => {
    const io = setup(0, agentJson());
    const done = `issue/30done/${ID}.md`;
    const body = anIssueBody(['aaaaaaa', 'bbbbbbb']);
    writeFile(io.root, done, body);
    rmSync(join(io.root, ISSUE));
    // 作業ツリーに未コミットの変更はない
    const fake = createFakeGit((cwd, args) =>
      args[0] === 'status' ? { status: 0, stdout: '', stderr: '' } : io.git(cwd, args),
    );

    const result = await run(ARGS, { ...io, git: fake.git });

    expect(result).toMatchObject({ kind: 'notRun', reason: expect.stringContaining('wip') });
    expect(existsSync(join(io.root, 'args.json'))).toBe(false);
    expect(readFileSync(join(io.root, done), 'utf8')).toBe(body);
  });

  it('(empty) 文書と対象外の設定だけ → 検査を起動せず issue を変えない', async () => {
    const io = setup(0, agentJson(), {
      files: ['README.md', '.pi/skills/work/SKILL.md', 'vitest.config.ts'],
    });
    expect(await run(ARGS, io)).toEqual({ kind: 'skipped', exitCode: 0 });
    expect(existsSync(join(io.root, 'args.json'))).toBe(false);
    expect(readFileSync(join(io.root, ISSUE), 'utf8')).toBe(anIssueBody(['aaaaaaa', 'bbbbbbb']));
  });

  it.each(['.pi/extensions/example/index.ts', 'src/example.test.ts', 'test/example.fixture.ts'])(
    '(happy) %s だけを変更 → 検査を実行して初めて記録欄を作る',
    async (file) => {
      const io = setup(0, agentJson(), { files: [file] });
      expect((await run(ARGS, io)).kind).toBe('result');
      expect(readFileSync(join(io.root, ISSUE), 'utf8')).toContain(`- Since: ${PARENT}`);
    },
  );

  it('(happy) 作業中の issue と未追跡の別 issue がある → 検査を実行できる', async () => {
    const io = setup(0, agentJson(), { status: ` M ${ISSUE}\0?? issue/01not_yet/別件.md\0` });
    expect((await run(ARGS, io)).kind).toBe('result');
  });

  it('(error) 未追跡のコードの後に別 issue がある → コードの変更を見落とさず起動を止める', async () => {
    const io = setup(0, agentJson(), {
      status: '?? issue/01not_yet/tool.ts\0?? issue/01not_yet/別件.md\0',
    });
    expect(await run(ARGS, io)).toMatchObject({
      kind: 'notRun',
      reason: 'the working tree has changes: issue/01not_yet/tool.ts',
    });
    expect(existsSync(join(io.root, 'args.json'))).toBe(false);
  });

  it('(error) ファイル一覧を取得した後に変更行の取得に失敗 → 範囲不明のまま検査しない', async () => {
    const io = setup(0, agentJson());
    const fake = createFakeGit((cwd, args) =>
      args.includes('-U0')
        ? { status: 1, stdout: '', stderr: 'cannot read patch' }
        : io.git(cwd, args),
    );
    expect(await run(ARGS, { ...io, git: fake.git })).toMatchObject({
      kind: 'notRun',
      reason: expect.stringContaining('cannot read patch'),
    });
    expect(existsSync(join(io.root, 'args.json'))).toBe(false);
  });

  it('(happy) 複数の Todo の履歴 → 最初の Todo の親を起点に変更テストも含めて検査する', async () => {
    const io = setup(0, agentJson());
    await run(ARGS, io);
    const args: unknown = JSON.parse(readFileSync(join(io.root, 'args.json'), 'utf8'));
    expect(args).toEqual(['--since', PARENT, '--include-test-changes', '--reporter', 'agent']);
  });

  it('(happy) フック由来の変数と通常の変数を持つ環境で検査対象のある issue → mutator の代役は通常の変数だけを受け取る', async () => {
    const io = setup(0, agentJson());
    const env = {
      ...process.env,
      GIT_DIR: '/hook/.git',
      GIT_INDEX_FILE: '/hook/.git/index',
      KEEP_ME: 'keep',
    };

    const result = await run(ARGS, { ...io, env });

    expect(result.kind).toBe('result');
    const seen: unknown = JSON.parse(readFileSync(join(io.root, 'env.json'), 'utf8'));
    expect(seen).toMatchObject({ KEEP_ME: 'keep' });
    expect(seen).not.toHaveProperty('GIT_DIR');
    expect(seen).not.toHaveProperty('GIT_INDEX_FILE');
  });

  it('(error) 履歴に別の作業が混ざる → mutator を起動しない', async () => {
    const io = setup(0, agentJson(), { extraCommit: 'eeeeeee' });
    const result = await run(ARGS, io);
    expect(result.kind).toBe('notRun');
    expect(existsSync(join(io.root, 'args.json'))).toBe(false);
  });

  it('(happy) 進捗とレポートが別々に届く → 元の JSON だけが保存される', async () => {
    const raw = agentJson();
    const io = setup(0, raw);
    writeFile(io.root, REPORT, 'previous report');
    const progress = join(io.root, 'progress.log');
    const progressFd = openSync(progress, 'w');
    try {
      const result = await run(ARGS, { ...io, progressFd });
      expect(result.kind).toBe('result');
    } finally {
      closeSync(progressFd);
    }
    expect(readFileSync(join(io.root, REPORT), 'utf8')).toBe(raw);
    expect(readFileSync(progress, 'utf8')).toBe('progress\n');
  });

  it('(error) 品質基準未達 → 終了コード 2 と今回の対応対象を返す', async () => {
    const io = setup(2, agentJson());
    const result = await run(ARGS, io);
    const body = readFileSync(join(io.root, ISSUE), 'utf8');
    expect(body).toContain(`- Since: ${PARENT}`);
    expect(body.split('### Actions')[0]).toContain('| 0.0% | 1 | 0 |');
    expect(result).toMatchObject({
      kind: 'result',
      exitCode: 2,
      report: {
        comparison: 'unavailable',
        actionableCount: 1,
        actionable: [{ reasons: ['changed'], variants: [{ key: 'k1' }] }],
      },
    });
  });

  it('(happy) Fixed のコミット後に再検査 → 初回の結果と対応を残し Verify だけに追記する', async () => {
    const check = setup(0, agentJson());
    await run(ARGS, check);
    const body = readFileSync(join(check.root, ISSUE), 'utf8')
      .replace('- Commit: -', '- Commit: ccccccc')
      .replace(/- <Fixed[^\n]+/, '- Fixed: k1 入力を改善');
    const io = setup(0, agentJson(), { extraCommit: 'ccccccc' });
    writeFile(io.root, ISSUE, body);
    expect(await run(VERIFY, io)).toMatchObject({ kind: 'result', since: PARENT });
    const result = readFileSync(join(io.root, ISSUE), 'utf8');
    expect(result).toBe(body.replace('\n\n## Pre-review', '\n| 0.0% | 1 | 0 |\n\n## Pre-review'));
    expect((await run(VERIFY, io)).kind).not.toBe('result');
    expect(readFileSync(join(io.root, ISSUE), 'utf8')).toBe(result);
  });

  it('(happy) Check と Verify → mutator はどちらも隔離処理を通して起動される', async () => {
    const check = setup(0, agentJson());
    const checkCalls: Parameters<WrapperIo['isolate']>[0][] = [];
    const checkIsolate: WrapperIo['isolate'] = (options) => {
      checkCalls.push(options);
      return check.isolate(options);
    };

    expect((await run(ARGS, { ...check, isolate: checkIsolate })).kind).toBe('result');
    expect(checkCalls).toHaveLength(1);
    expect(checkCalls[0]).toMatchObject({
      root: check.root,
      args: ['--since', PARENT, '--include-test-changes', '--reporter', 'agent'],
      env: check.env,
      stdout: expect.any(Number),
      stderr: check.progressFd,
    });

    const body = readFileSync(join(check.root, ISSUE), 'utf8')
      .replace('- Commit: -', '- Commit: ccccccc')
      .replace(/- <Fixed[^\n]+/, '- Fixed: k1 入力を改善');
    const io = setup(0, agentJson(), { extraCommit: 'ccccccc' });
    writeFile(io.root, ISSUE, body);
    const verifyCalls: Parameters<WrapperIo['isolate']>[0][] = [];
    const verifyIsolate: WrapperIo['isolate'] = (options) => {
      verifyCalls.push(options);
      return io.isolate(options);
    };

    expect((await run(VERIFY, { ...io, isolate: verifyIsolate })).kind).toBe('result');
    expect(verifyCalls).toHaveLength(1);
    expect(verifyCalls[0]).toMatchObject({
      root: io.root,
      args: ['--since', PARENT, '--include-test-changes', '--reporter', 'agent'],
      env: io.env,
      stdout: expect.any(Number),
      stderr: io.progressFd,
    });
  });

  it('(error) 初回と比較起点が異なる → Verify を起動せず記録を残す', async () => {
    const io = setup(0, agentJson(), { extraCommit: 'ccccccc' });
    const check = setup(0, agentJson());
    await run(ARGS, check);
    const body = readFileSync(join(check.root, ISSUE), 'utf8')
      .replace(PARENT, '2222222')
      .replace('- Commit: -', '- Commit: ccccccc\n- Fixed: k1 入力を改善');
    writeFile(io.root, ISSUE, body);
    expect(await run(VERIFY, io)).toMatchObject({
      kind: 'notRun',
      reason: expect.stringContaining('Since'),
    });
    expect(existsSync(join(io.root, 'args.json'))).toBe(false);
    expect(readFileSync(join(io.root, ISSUE), 'utf8')).toBe(body);
  });

  it('(error) 検査中に issue が更新される → 編集を上書きしない', async () => {
    const io = setup(0, agentJson());
    const edited = anIssueBody(['aaaaaaa', 'bbbbbbb']) + '別の記録\n';
    const fake = createFakeGit((cwd, args) => {
      if (args[0] === 'log') writeFile(io.root, ISSUE, edited);
      return io.git(cwd, args);
    });
    expect(await run(ARGS, { ...io, git: fake.git })).toMatchObject({
      kind: 'error',
      reason: expect.stringContaining('issue moved or changed'),
    });
    expect(readFileSync(join(io.root, ISSUE), 'utf8')).toBe(edited);
  });

  it('(error) mutator が未導入 → 起動失敗を報告する', async () => {
    const io = setup(0, agentJson());
    rmSync(join(io.root, 'node_modules/.bin/mutator'));
    expect(await run(ARGS, io)).toMatchObject({
      kind: 'error',
      exitCode: 1,
      reason: expect.stringContaining('ENOENT'),
    });
  });

  it('(error) 変異前のテストが失敗 → 終了コード 4 を維持する', async () => {
    expect(await run(ARGS, setup(4, ''))).toEqual({
      kind: 'error',
      exitCode: 4,
      reason: 'mutator exited with 4',
    });
  });

  it('(error) 前回の保存結果があり今回のレポートが壊れている → 古い結果で成功にしない', async () => {
    const io = setup(0, '{"version":1}');
    writeFile(io.root, REPORT, agentJson());
    expect(await run(ARGS, io)).toMatchObject({ kind: 'error', exitCode: 1 });
    expect(existsSync(join(io.root, REPORT))).toBe(false);
    expect(readFileSync(join(io.root, ISSUE), 'utf8')).toBe(anIssueBody(['aaaaaaa', 'bbbbbbb']));
  });
});
