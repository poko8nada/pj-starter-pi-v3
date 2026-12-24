/**
 * Vitest 起動の入口が、フック由来の GIT_* を除いた環境と元の引数・終了コードを引き渡すことを、代役の実行ファイルで確かめる。
 *
 * package.json の test・test:run・test:related の各スクリプト文字列をそのまま使い、
 * 一時ルートに写した tooling/vitest と node_modules/.bin/vitest の代役を起動する。
 */

import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  fakeRoot,
  linkNodeBin,
  linkNodeModule,
  writeFile,
} from '../test-support/file-tree.fixture.ts';
import { runVitest } from './index.ts';

interface RunResult {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
}

interface RootSetup {
  readonly root: string;
}

/** JSON の値がオブジェクトか返す */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** JSON ファイルを読む */
function readJson(path: string): unknown {
  const value: unknown = JSON.parse(readFileSync(path, 'utf8'));
  return value;
}

/** JSON ファイルを読み、オブジェクトであることを確かめる */
function readRecord(path: string): Record<string, unknown> {
  const value = readJson(path);
  if (!isRecord(value)) {
    throw new Error(`${path} must be a JSON object`);
  }
  return value;
}

/** package.json のスクリプト文字列を返す */
function scriptOf(name: string): string {
  const raw = readRecord(join(process.cwd(), 'package.json'));
  if (!isRecord(raw.scripts)) {
    throw new Error('package.json has no scripts');
  }
  const script = raw.scripts[name];
  if (typeof script !== 'string') {
    throw new Error(`package.json has no script: ${name}`);
  }
  return script;
}

/** 代役の Vitest を書き、実行可能にする */
function writeStub(root: string, exitCode: number): void {
  const path = writeFile(
    root,
    'node_modules/.bin/vitest',
    `#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
fs.writeFileSync(path.join(process.cwd(), 'env.json'), JSON.stringify(process.env));
fs.writeFileSync(path.join(process.cwd(), 'args.json'), JSON.stringify(process.argv.slice(2)));
process.exitCode = ${exitCode};
`,
  );
  chmodSync(path, 0o755);
}

/** 入口と代役を置いた一時ルートを作る */
function setupRoot(exitCode: number): RootSetup {
  const root = fakeRoot();
  cpSync(join(process.cwd(), 'tooling', 'git'), join(root, 'tooling', 'git'), {
    recursive: true,
  });
  cpSync(join(process.cwd(), 'tooling', 'vitest'), join(root, 'tooling', 'vitest'), {
    recursive: true,
  });
  writeStub(root, exitCode);
  return { root };
}

/** package.json の入口から、渡した引数でスクリプトを起動する */
function runScript(
  root: string,
  name: string,
  args: readonly string[],
  env: NodeJS.ProcessEnv,
): RunResult {
  const script = scriptOf(name);
  const result = spawnSync('sh', ['-c', `${script} "$@"`, 'sh', ...args], {
    cwd: root,
    encoding: 'utf8',
    env,
  });
  return {
    status: result.status ?? -1,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}

describe('vitest launch', () => {
  it('(happy) Gitの環境変数を引き継いだ検査の起動元 → 代役に渡る環境から GIT_* が除かれる', () => {
    const { root } = setupRoot(0);
    for (const entry of ['test', 'test:run', 'test:related']) {
      const marker = `keep-${entry}`;
      const env = {
        ...process.env,
        GIT_DIR: '/hook/.git',
        GIT_INDEX_FILE: '/hook/.git/index',
        KEEP_ME: marker,
      };

      const result = runScript(root, entry, [], env);

      expect(result.status).toBe(0);
      const seen = readRecord(join(root, 'env.json'));
      expect(seen.KEEP_ME).toBe(marker);
      expect(seen.GIT_DIR).toBeUndefined();
      expect(seen.GIT_INDEX_FILE).toBeUndefined();
    }
  });

  it('(happy) 通常実行と一括実行に追加の引数がある → 追加引数を保ち一括実行だけにrunが指定される', () => {
    const { root } = setupRoot(0);
    const extra = ['--watch=false', 'src/a b.ts'];

    const normal = runScript(root, 'test', extra, { ...process.env });
    const normalArgs = readJson(join(root, 'args.json'));
    const bulk = runScript(root, 'test:run', extra, { ...process.env });
    const bulkArgs = readJson(join(root, 'args.json'));

    expect(normal.status).toBe(0);
    expect(normalArgs).toEqual(extra);
    expect(bulk.status).toBe(0);
    expect(bulkArgs).toEqual(['run', ...extra]);
  });

  it('(happy) 空白を含む複数の対象を test:related に渡す → 分割されずに関連テストの単発実行へ届く', () => {
    const { root } = setupRoot(0);
    const targets = ['src/a b.ts', 'src/c.ts'];

    const result = runScript(root, 'test:related', targets, { ...process.env });

    expect(result.status).toBe(0);
    expect(readJson(join(root, 'args.json'))).toEqual(['related', '--run', ...targets]);
  });

  it('(error) 実行先が失敗の終了コードを返す → test:run の呼び出し元にその終了コードが返る', () => {
    const { root } = setupRoot(7);

    const result = runScript(root, 'test:run', [], { ...process.env });

    expect(result.status).toBe(7);
  });

  it('(error) Vitestの実行ファイルがない → 起動できなかった理由を伴う失敗が返る', () => {
    const root = fakeRoot();

    const result = runVitest(['run'], { root, env: { ...process.env, GIT_DIR: '/hook/.git' } });

    expect(result.kind).toBe('failed');
    if (result.kind === 'failed') {
      expect(result.reason).toContain('vitest');
    }
  });

  it('(happy) 一時プロジェクトに共有Fixtureを利用するテストと無関係のテストがある → 共有Fixtureに依存するテストだけが実行される', () => {
    const root = fakeRoot();
    linkNodeBin(root, 'vitest');
    linkNodeModule(root, 'vitest');
    writeFile(root, 'package.json', '{"type":"module"}\n');
    writeFile(root, 'shared.fixture.ts', 'export const shared = 1;\n');
    writeFile(
      root,
      'src/uses.test.ts',
      `import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { shared } from '../shared.fixture.ts';

it('(happy) 共有Fixtureを参照する → 値が読み込める', () => {
  expect(shared).toBe(1);
  writeFileSync(join(process.cwd(), 'uses.ran'), '');
});
`,
    );
    writeFile(
      root,
      'src/unrelated.test.ts',
      `import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

it('(happy) 無関係なテストを実行する → テストが成功する', () => {
  expect(1).toBe(1);
  writeFileSync(join(process.cwd(), 'unrelated.ran'), '');
});
`,
    );

    const result = spawnSync(
      process.execPath,
      [
        join(process.cwd(), 'tooling', 'vitest', 'index.ts'),
        'related',
        '--run',
        'shared.fixture.ts',
      ],
      { cwd: root, encoding: 'utf8', env: { ...process.env } },
    );

    expect(result.status).toBe(0);
    expect(existsSync(join(root, 'uses.ran'))).toBe(true);
    expect(existsSync(join(root, 'unrelated.ran'))).toBe(false);
  });
});
