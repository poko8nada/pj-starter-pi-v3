/**
 * テスト起動の共通ラッパが、フック由来の GIT_* を除いた環境と元の引数・終了コードを引き渡すことを、代役の実行ファイルで確かめる。
 *
 * package.json の test・test:run・test:related・mutator の各スクリプト文字列をそのまま使い、
 * 一時ルートに写した lib/test-launch.mjs と node_modules/.bin の代役を起動する。
 * mutator の変異実行は隔離された clone で起動するため、代役の pnpm を用意する。
 */

import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fakeRoot, writeFile } from '../test/scripts.fixture.ts';
import { git } from './git-env.mjs';

interface RunResult {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
}

interface RootSetup {
  readonly root: string;
  readonly binDir: string;
  readonly head: string;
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

/** 共通処理で git を実行し、失敗したら投げる */
function gitIn(cwd: string, args: readonly string[]): string {
  const result = git(cwd, args, process.env);
  if (result.error !== undefined || result.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${result.error ?? result.stderr}`);
  }
  return result.stdout;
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

/** clone 内で動く代役 mutator のスクリプトを返す */
function cloneMutatorStub(exitCode: number): string {
  return [
    '#!/usr/bin/env node',
    "const fs = require('node:fs');",
    "const path = require('node:path');",
    'const out = process.env.STUB_OUT_DIR;',
    "fs.writeFileSync(path.join(out, 'env.json'), JSON.stringify(process.env));",
    "fs.writeFileSync(path.join(out, 'args.json'), JSON.stringify(process.argv.slice(2)));",
    "fs.writeFileSync(path.join(out, 'state.json'), JSON.stringify({ cwd: process.cwd(), seed: fs.readFileSync(path.join(process.cwd(), 'seed.txt'), 'utf8') }));",
    `process.exitCode = ${exitCode};`,
  ].join('\n');
}

/** 隔離内の install の代わりに clone へ代役 mutator を置く pnpm のスクリプトを返す */
function pnpmScript(exitCode: number): string {
  return [
    '#!/usr/bin/env node',
    "const fs = require('node:fs');",
    "const path = require('node:path');",
    "const dir = path.join(process.cwd(), 'node_modules', '.bin');",
    'fs.mkdirSync(dir, { recursive: true });',
    "const bin = path.join(dir, 'mutator');",
    `fs.writeFileSync(bin, ${JSON.stringify(cloneMutatorStub(exitCode))});`,
    'fs.chmodSync(bin, 0o755);',
  ].join('\n');
}

/** ラッパと代役を置いた一時ルートを作る */
function setupRoot(exitCode: number): RootSetup {
  const root = fakeRoot();
  mkdirSync(join(root, 'lib'), { recursive: true });
  copyFileSync(join(process.cwd(), 'lib', 'test-launch.mjs'), join(root, 'lib', 'test-launch.mjs'));
  copyFileSync(join(process.cwd(), 'lib', 'git-env.mjs'), join(root, 'lib', 'git-env.mjs'));
  copyFileSync(
    join(process.cwd(), 'lib', 'mutator-sandbox.mjs'),
    join(root, 'lib', 'mutator-sandbox.mjs'),
  );
  writeFile(root, 'seed.txt', 'seed\n');
  gitIn(root, ['init', '-q']);
  gitIn(root, ['config', 'user.email', 'test@example.com']);
  gitIn(root, ['config', 'user.name', 'test']);
  gitIn(root, ['add', '.']);
  gitIn(root, ['commit', '-q', '-m', 'seed']);
  const head = gitIn(root, ['rev-parse', 'HEAD']).trim();
  writeStub(root, 'vitest', exitCode);
  writeStub(root, 'mutator', exitCode);
  const binDir = fakeRoot();
  const pnpm = join(binDir, 'pnpm');
  writeFile(binDir, 'pnpm', pnpmScript(exitCode));
  chmodSync(pnpm, 0o755);
  return { root, binDir, head };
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
    const { root, binDir } = setupRoot(0);
    const outDir = fakeRoot();
    for (const entry of ENTRIES) {
      const marker = `keep-${entry}`;
      const env = {
        ...process.env,
        PATH: `${binDir}${delimiter}${process.env.PATH ?? ''}`,
        STUB_OUT_DIR: outDir,
        GIT_DIR: '/hook/.git',
        GIT_INDEX_FILE: '/hook/.git/index',
        KEEP_ME: marker,
      };

      const result = runScript(root, entry, [], env);

      expect(result.status).toBe(0);
      const path = entry === 'mutator' ? join(outDir, 'env.json') : join(root, 'env.json');
      const seen = readRecord(path);
      expect(seen.KEEP_ME).toBe(marker);
      expect(seen.GIT_DIR).toBeUndefined();
      expect(seen.GIT_INDEX_FILE).toBeUndefined();
    }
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

  it('(happy) mutator accept → 変異を実行しないサブコマンドは隔離せず直接起動する', () => {
    const { root, binDir } = setupRoot(0);
    const outDir = fakeRoot();
    const env = {
      ...process.env,
      PATH: `${binDir}${delimiter}${process.env.PATH ?? ''}`,
      STUB_OUT_DIR: outDir,
      GIT_DIR: '/hook/.git',
      KEEP_ME: 'accept',
    };

    const result = runScript(root, 'mutator', ['accept', 'k1', '--reason', 'why'], env);

    expect(result.status).toBe(0);
    expect(readJson(join(root, 'args.json'))).toEqual(['accept', 'k1', '--reason', 'why']);
    const seen = readRecord(join(root, 'env.json'));
    expect(seen.KEEP_ME).toBe('accept');
    expect(seen.GIT_DIR).toBeUndefined();
    expect(existsSync(join(outDir, 'env.json'))).toBe(false);
  });

  it('(error) mutator の隔離に失敗する → 元ツリーで代替実行せず失敗する', () => {
    const { root, binDir } = setupRoot(0);
    rmSync(join(root, '.git'), { recursive: true, force: true });
    const outDir = fakeRoot();
    const env = {
      ...process.env,
      PATH: `${binDir}${delimiter}${process.env.PATH ?? ''}`,
      STUB_OUT_DIR: outDir,
      KEEP_ME: 'fallback-no',
    };

    const result = runScript(root, 'mutator', [], env);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('test-launch:');
    expect(existsSync(join(root, 'env.json'))).toBe(false);
    expect(existsSync(join(outDir, 'env.json'))).toBe(false);
  });

  it('(happy) mutator の手動実行 → 隔離された clone で起動し、元ツリーの未コミット変更を写さない', () => {
    const { root, binDir, head } = setupRoot(0);
    const outDir = fakeRoot();
    writeFile(root, 'seed.txt', 'dirty\n');
    const env = {
      ...process.env,
      PATH: `${binDir}${delimiter}${process.env.PATH ?? ''}`,
      STUB_OUT_DIR: outDir,
      GIT_DIR: join(root, '.git'),
      KEEP_ME: 'keep',
    };

    const result = runScript(root, 'mutator', ['--since', 'HEAD'], env);

    expect(result.status).toBe(0);
    expect(readJson(join(outDir, 'args.json'))).toEqual(['--since', head]);
    const seen = readRecord(join(outDir, 'env.json'));
    expect(seen.KEEP_ME).toBe('keep');
    expect(seen.GIT_DIR).toBeUndefined();
    const state = readRecord(join(outDir, 'state.json'));
    expect(state.seed).toBe('seed\n');
    expect(existsSync(String(state.cwd))).toBe(false);
    expect(existsSync(join(root, 'env.json'))).toBe(false);
    expect(readFileSync(join(root, 'seed.txt'), 'utf8')).toBe('dirty\n');
  });
});
