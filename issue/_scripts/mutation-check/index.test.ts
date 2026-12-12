import { spawnSync } from 'node:child_process';
import { chmodSync, closeSync, existsSync, openSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fakeRoot, writeFile } from '../../../test/scripts.fixture.ts';
import { createFakeGit } from '../../../test/fake-git.fixture.ts';
import { run, type WrapperIo } from './index.ts';
import { anIssueBody } from './issue.fixture.ts';

const ID = '261130_AAA_01';
const ARGS = ['--issue', ID];
const PARENT = '1111111';
const REPORT = '.mutator/agent.json';

function agentJson(): string {
  return (
    JSON.stringify(
      {
        version: 1,
        score: 0,
        counts: { Survived: 1 },
        gaps: [{ key: 'k1', file: 'lib/b.ts', line: 4, original: 'true', gap: 'notDetected' }],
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

/** 実行ファイルとの境界で引数と出力を確かめる。履歴だけは Git に書き込まない。 */
function setup(exitCode: number, stdout: string, extraCommit = ''): WrapperIo {
  const root = fakeRoot();
  const path = `issue/10wip/${ID}.md`;
  writeFile(root, path, anIssueBody(['aaaaaaa', 'bbbbbbb'], ['ccccccc', 'ddddddd']));
  const fake = createFakeGit((_cwd, args) => {
    const command = args.join(' ');
    const patch = `diff --no-color --no-ext-diff --no-textconv --no-renames -U0 ${PARENT}..HEAD -- :(literal)`;
    const outputs = new Map([
      [patch + 'lib/a.ts', '@@ -4 +5 @@\n-false\n+true\n'],
      [patch + 'lib/b.ts', '@@ -4 +4 @@\n-false\n+true\n'],
      ['rev-parse --verify aaaaaaa^', PARENT + '\n'],
      [
        `log --format=%H ${PARENT}..HEAD`,
        [extraCommit, 'ddddddd', 'ccccccc', 'bbbbbbb', 'aaaaaaa'].join('\n'),
      ],
      ['status --porcelain', ` M ${path}\n`],
      [`diff --name-only -z --no-renames ${PARENT}..HEAD`, 'lib/a.ts\0lib/b.ts\0'],
    ]);
    const output = outputs.get(command);
    if (output === undefined) throw new Error(`unexpected: ${command}`);
    return { status: 0, stdout: output, stderr: '' };
  });
  const bin = writeFile(
    root,
    'node_modules/.bin/mutator',
    `#!/usr/bin/env node
const root = ${JSON.stringify(root)};
const fs = require('node:fs');
if (fs.realpathSync(process.cwd()) !== fs.realpathSync(root)) throw new Error('wrong working directory');
fs.writeFileSync(${JSON.stringify(join(root, 'args.json'))}, JSON.stringify(process.argv.slice(2)));
process.stderr.write('progress\\n');
process.stdout.write(${JSON.stringify(stdout)});
process.exitCode = ${exitCode};
`,
  );
  chmodSync(bin, 0o755);
  return { root, progressFd: process.stderr.fd, git: fake.git };
}

describe('mutation-check for an issue', () => {
  it('(happy) --help → 検査を実行せず使い方を案内する', async () => {
    expect(await run(['--help'], setup(0, agentJson()))).toEqual({ kind: 'help', exitCode: 0 });
  });

  it('(happy) CLI で --help → 起動方法を標準出力に表示して正常終了する', () => {
    const result = spawnSync(process.execPath, [join(import.meta.dirname, 'index.ts'), '--help'], {
      cwd: fakeRoot(),
      encoding: 'utf8',
    });
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('--issue <ID>');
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

  it.each(['rev-parse', 'log', 'status', 'diff'])(
    '(error) git %s に失敗 → 理由を示して検査を止める',
    async (command) => {
      const io = setup(0, agentJson());
      const fake = createFakeGit((cwd, args) =>
        args[0] === command
          ? { status: 1, stdout: '', stderr: 'fatal: repository error' }
          : io.git(cwd, args),
      );
      expect(await run(ARGS, { ...io, git: fake.git })).toMatchObject({
        kind: 'notRun',
        reason: expect.stringContaining('fatal: repository error'),
      });
    },
  );
  it('(happy) 複数回の修正を含む履歴 → 最初の Todo の親を起点に変更テストも含めて検査する', async () => {
    const io = setup(0, agentJson());
    await run(ARGS, io);
    const args: unknown = JSON.parse(readFileSync(join(io.root, 'args.json'), 'utf8'));
    expect(args).toEqual(['--since', PARENT, '--include-test-changes', '--reporter', 'agent']);
  });

  it('(error) 履歴に別の作業が混ざる → mutator を起動しない', async () => {
    const io = setup(0, agentJson(), 'eeeeeee');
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
    const result = await run(ARGS, setup(2, agentJson()));
    expect(result).toMatchObject({
      kind: 'result',
      exitCode: 2,
      report: { comparison: 'unavailable', actionable: [{ key: 'k1' }] },
    });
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
  });
});
