import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { writeFile } from '../test-support/file-tree.fixture.ts';
import {
  readJsonArray,
  readJsonRecord,
  realRunnerRoot,
  runPackageScript,
  runVitestCli,
  stubRoot,
  toolingOnlyRoot,
} from './vitest.fixture.ts';

function logLines(path: string): string[] {
  return readFileSync(path, 'utf8').trim().split('\n');
}

function writeMarkerTest(root: string, file: string, label: string, extraImport = ''): void {
  writeFile(
    root,
    file,
    `import { appendFileSync } from 'node:fs';
${extraImport}
appendFileSync(${JSON.stringify(join(root, 'run.log'))}, '${label}\\n');
`,
  );
}

describe('Vitest CLI', () => {
  it.each([
    {
      name: '通常テスト',
      script: 'test',
      args: ['--watch=false', 'src/a b.ts'],
      expectedArgs: ['--watch=false', 'src/a b.ts'],
    },
    {
      name: '一括テスト',
      script: 'test:run',
      args: ['--watch=false', 'src/a b.ts'],
      expectedArgs: ['run', '--watch=false', 'src/a b.ts'],
    },
    {
      name: '関連テスト',
      script: 'test:related',
      args: ['src/a b.ts', 'src/c.ts'],
      expectedArgs: ['related', '--run', 'src/a b.ts', 'src/c.ts'],
    },
  ])(
    '$name の script → 空白入りの引数を分割せずに渡し、親の Git 環境を持ち込まず、終了コードをそのまま伝える',
    ({ script, args, expectedArgs }) => {
      const root = stubRoot(7);

      const result = runPackageScript(root, script, args, {
        ...process.env,
        GIT_DIR: '/hook/.git',
        GIT_INDEX_FILE: '/hook/.git/index',
        KEEP_ME: 'keep-me',
      });

      expect(result.status).toBe(7);
      expect(readJsonArray(join(root, 'args.json'))).toEqual(expectedArgs);
      const env = readJsonRecord(join(root, 'env.json'));
      expect(env.KEEP_ME).toBe('keep-me');
      expect(env.GIT_DIR).toBeUndefined();
      expect(env.GIT_INDEX_FILE).toBeUndefined();
    },
  );

  it('Vitest の実行ファイルがない → 理由を示して非ゼロで失敗する', () => {
    const root = toolingOnlyRoot();

    const result = runVitestCli(root, ['run']);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('vitest:');
    expect(result.stderr).toContain('ENOENT');
  });

  it('実際の設定とディレクトリ構成で 3 プロジェクトを実行 → 対象が重複も漏れもなく選ばれる', () => {
    const root = realRunnerRoot();
    writeMarkerTest(root, 'root.test.ts', 'root');
    writeMarkerTest(root, 'tooling/harness.test.ts', 'harness');
    writeMarkerTest(root, 'starter/sync.test.ts', 'starter');
    writeMarkerTest(root, 'issue/management/check.test.ts', 'management');
    writeMarkerTest(root, 'issue/mutation-check/check.test.ts', 'mutation');
    writeMarkerTest(root, '.pi/pi.test.ts', 'pi');

    const result = runVitestCli(root, ['run'], { ...process.env, GIT_DIR: '/hook/.git' });

    expect(result.status).toBe(0);
    expect(logLines(join(root, 'run.log')).toSorted()).toEqual([
      'harness',
      'management',
      'mutation',
      'pi',
      'root',
      'starter',
    ]);
  });

  it('共有支援ファイルが変わったとき → それに依存するテストだけが選ばれる', () => {
    const root = realRunnerRoot();
    writeFile(root, 'tooling/shared.fixture.ts', 'export const shared = 1;\n');
    writeMarkerTest(
      root,
      'tooling/dep.test.ts',
      'dep',
      "import { shared } from './shared.fixture.ts';\nvoid shared;",
    );
    writeMarkerTest(root, 'tooling/unrelated.test.ts', 'unrelated');
    writeMarkerTest(root, 'root.test.ts', 'root');
    writeMarkerTest(root, '.pi/pi.test.ts', 'pi');
    const logPath = join(root, 'run.log');

    const first = runVitestCli(root, ['related', '--run', 'tooling/shared.fixture.ts']);

    expect(first.status, first.stderr).toBe(0);
    expect(logLines(logPath)).toEqual(['dep']);

    rmSync(logPath, { force: true });
    const second = runVitestCli(root, ['related', '--run', 'tooling/unrelated.test.ts']);

    expect(second.status).toBe(0);
    expect(logLines(logPath)).toEqual(['unrelated']);
  });
});
