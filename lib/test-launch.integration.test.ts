/**
 * テスト起動の共通ラッパが、フック由来の GIT_* を除いた環境と元の引数・終了コードを引き渡すことを、代役の実行ファイルで確かめる。
 *
 * package.json の test・test:run・test:related・mutator の各スクリプト文字列をそのまま使い、
 * 一時ルートに写した lib/test-launch.mjs と node_modules/.bin の代役を起動する。
 */

import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fakeRoot, writeFile } from '../test/scripts.fixture.ts';

interface RunResult {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
}

const ENTRIES: readonly string[] = ['test', 'test:run', 'test:related', 'mutator'];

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

/** 代役の実行ファイルを書き、実行可能にする */
function writeStub(root: string, name: string, exitCode: number): void {
  const path = writeFile(
    root,
    `node_modules/.bin/${name}`,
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

/** ラッパと代役を置いた一時ルートを作る */
function setupRoot(exitCode: number): string {
  const root = fakeRoot();
  mkdirSync(join(root, 'lib'), { recursive: true });
  copyFileSync(join(process.cwd(), 'lib', 'test-launch.mjs'), join(root, 'lib', 'test-launch.mjs'));
  copyFileSync(join(process.cwd(), 'lib', 'git-env.mjs'), join(root, 'lib', 'git-env.mjs'));
  writeStub(root, 'vitest', exitCode);
  writeStub(root, 'mutator', exitCode);
  return root;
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

describe('test-launch', () => {
  it('(happy) 4つの入口から代役を起動 → すべての入口で GIT_* が除かれた環境になる', () => {
    const root = setupRoot(0);
    for (const entry of ENTRIES) {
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

  it('(happy) 空白を含む複数の対象を test:related に渡す → 分割されずに関連テストの単発実行へ届く', () => {
    const root = setupRoot(0);
    const targets = ['src/a b.ts', 'src/c.ts'];

    const result = runScript(root, 'test:related', targets, { ...process.env });

    expect(result.status).toBe(0);
    expect(readJson(join(root, 'args.json'))).toEqual(['related', '--run', ...targets]);
  });

  it('(error) 実行先が失敗の終了コードを返す → test:run の呼び出し元にその終了コードが返る', () => {
    const root = setupRoot(7);

    const result = runScript(root, 'test:run', [], { ...process.env });

    expect(result.status).toBe(7);
  });
});
