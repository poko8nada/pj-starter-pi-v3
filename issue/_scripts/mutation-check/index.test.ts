import { chmodSync, existsSync, readFileSync } from 'node:fs';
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
        gaps: [{ key: 'k1', file: 'lib/a.ts', line: 4, gap: 'notDetected' }],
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
    const command = args[0] === 'rev-parse' ? args.join(' ') : args[0];
    const outputs = new Map([
      ['rev-parse --verify aaaaaaa^', PARENT + '\n'],
      ['log', [extraCommit, 'ddddddd', 'ccccccc', 'bbbbbbb', 'aaaaaaa'].join('\n')],
      ['status', ` M ${path}\n`],
      ['diff', 'lib/a.ts\0'],
    ]);
    const output = outputs.get(command);
    if (output === undefined) throw new Error(`unexpected: ${command}`);
    return { status: 0, stdout: output, stderr: '' };
  });
  const bin = writeFile(
    root,
    'node_modules/.bin/mutator',
    `#!/usr/bin/env node
require('node:fs').writeFileSync('args.json', JSON.stringify(process.argv.slice(2)));
process.stderr.write('progress\\n');
process.stdout.write(${JSON.stringify(stdout)});
process.exitCode = ${exitCode};
`,
  );
  chmodSync(bin, 0o755);
  return { root, git: fake.git };
}

describe('mutation-check for an issue', () => {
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
    await run(ARGS, io);
    expect(readFileSync(join(io.root, REPORT), 'utf8')).toBe(raw);
  });

  it('(error) 品質基準未達 → 終了コード 2 と今回の対応対象を返す', async () => {
    const result = await run(ARGS, setup(2, agentJson()));
    expect(result).toMatchObject({
      kind: 'result',
      exitCode: 2,
      report: { actionable: [{ key: 'k1' }] },
    });
  });

  it('(error) 変異前のテストが失敗 → 終了コード 4 を維持する', async () => {
    expect(await run(ARGS, setup(4, ''))).toMatchObject({ kind: 'error', exitCode: 4 });
  });

  it('(error) 前回の保存結果があり今回のレポートが壊れている → 古い結果で成功にしない', async () => {
    const io = setup(0, '{"version":1}');
    writeFile(io.root, REPORT, agentJson());
    expect(await run(ARGS, io)).toMatchObject({ kind: 'error', exitCode: 1 });
    expect(existsSync(join(io.root, REPORT))).toBe(false);
  });
});
