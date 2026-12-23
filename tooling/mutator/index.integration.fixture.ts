// Mutator の結合テストで共有する一時リポジトリ・CLI・レポートの補助である。
import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { linkNodeModule } from '../../test/scripts.fixture.ts';
import { tempDir } from '../../test/temp-dir.fixture.ts';
import { gitRepo } from '../test-support/git-repo.fixture.ts';

/** 実行可能なファイルを書く */
export function writeExecutable(dir: string, name: string, content: string): void {
  const target = join(dir, name);
  writeFileSync(target, content);
  chmodSync(target, 0o755);
}

/** JSON の値がオブジェクトか返す */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function readJson(path: string): unknown {
  const value: unknown = JSON.parse(readFileSync(path, 'utf8'));
  return value;
}

export function readJsonObject(path: string): Record<string, unknown> {
  const value = readJson(path);
  if (!isRecord(value)) {
    throw new Error(`${path} must be a JSON object`);
  }
  return value;
}

export function packageScript(name: string): string {
  const parsed = readJsonObject(join(process.cwd(), 'package.json'));
  if (!isRecord(parsed.scripts)) {
    throw new Error('package.json has no scripts');
  }
  const script = parsed.scripts[name];
  if (typeof script !== 'string') {
    throw new Error(`package.json has no script: ${name}`);
  }
  return script;
}

export function cliMutatorStub(exitCode: number): string {
  return [
    '#!/usr/bin/env node',
    "const fs = require('node:fs');",
    "const path = require('node:path');",
    'const out = process.env.STUB_OUT_DIR;',
    "if (!out) throw new Error('STUB_OUT_DIR is required');",
    "fs.writeFileSync(path.join(out, 'env.json'), JSON.stringify(process.env));",
    "fs.writeFileSync(path.join(out, 'args.json'), JSON.stringify(process.argv.slice(2)));",
    "const seedPath = path.join(process.cwd(), 'seed.txt');",
    "const seed = fs.existsSync(seedPath) ? fs.readFileSync(seedPath, 'utf8') : null;",
    "fs.writeFileSync(path.join(out, 'state.json'), JSON.stringify({ cwd: process.cwd(), seed }));",
    `process.exitCode = ${exitCode};`,
  ].join('\n');
}

export function cliPnpmStub(exitCode: number): string {
  return [
    '#!/usr/bin/env node',
    "const fs = require('node:fs');",
    "const path = require('node:path');",
    "const dir = path.join(process.cwd(), 'node_modules', '.bin');",
    'fs.mkdirSync(dir, { recursive: true });',
    "const bin = path.join(dir, 'mutator');",
    `fs.writeFileSync(bin, ${JSON.stringify(cliMutatorStub(exitCode))});`,
    'fs.chmodSync(bin, 0o755);',
  ].join('\n');
}

export interface CliSetup {
  readonly origin: string;
  readonly head: string;
  readonly binDir: string;
  readonly outDir: string;
}

export function setupCli(exitCode: number): CliSetup {
  const repo = gitRepo({ files: { 'seed.txt': 'seed\n' }, commit: 'seed' });
  const origin = repo.dir;
  cpSync(join(process.cwd(), 'tooling', 'mutator'), join(origin, 'tooling', 'mutator'), {
    recursive: true,
  });
  cpSync(join(process.cwd(), 'tooling', 'git'), join(origin, 'tooling', 'git'), {
    recursive: true,
  });
  cpSync(join(process.cwd(), 'mutator.config.ts'), join(origin, 'mutator.config.ts'));
  cpSync(join(process.cwd(), 'harness.config.ts'), join(origin, 'harness.config.ts'));
  repo.git.stageAll(origin);
  repo.git.commit(origin, 'tooling');
  const head = repo.git.headCommit(origin);
  const binDir = tempDir();
  writeExecutable(binDir, 'pnpm', cliPnpmStub(exitCode));
  const outDir = tempDir();
  const stub = join(origin, 'node_modules', '.bin', 'mutator');
  mkdirSync(dirname(stub), { recursive: true });
  writeFileSync(stub, cliMutatorStub(exitCode));
  chmodSync(stub, 0o755);
  linkNodeModule(origin, '@mizchi/mutator');
  return { origin, head, binDir, outDir };
}

export function runCliScript(
  root: string,
  args: readonly string[],
  env: NodeJS.ProcessEnv,
): { readonly status: number; readonly stdout: string; readonly stderr: string } {
  const script = packageScript('mutator');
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

export function reportText(): string {
  return (
    JSON.stringify({
      version: 1,
      scope: 'diff',
      comparison: 'unavailable',
      findings: [],
      score: null,
      counts: {},
      gaps: [],
      warnings: [],
    }) + '\n'
  );
}

export function reportMutatorScript(report: string, exitCode = 0): string {
  return [
    '#!/usr/bin/env node',
    "const fs = require('node:fs');",
    'const argsFile = process.env.REPORT_ARGS_FILE;',
    'if (argsFile) fs.writeFileSync(argsFile, JSON.stringify(process.argv.slice(2)));',
    `process.stdout.write(${JSON.stringify(report)});`,
    "process.stderr.write('mutator-progress\\n');",
    `process.exitCode = ${exitCode};`,
  ].join('\n');
}
