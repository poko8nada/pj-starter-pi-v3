import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, cpSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  fakeRoot,
  linkNodeBin,
  linkNodeModule,
  writeFile,
} from '../test-support/file-tree.fixture.ts';

export interface ScriptRunResult {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function readJsonRecord(path: string): Record<string, unknown> {
  const value: unknown = JSON.parse(readFileSync(path, 'utf8'));
  if (!isRecord(value)) {
    throw new Error(`${path} must be a JSON object`);
  }
  return value;
}

export function readJsonArray(path: string): readonly unknown[] {
  const value: unknown = JSON.parse(readFileSync(path, 'utf8'));
  if (!Array.isArray(value)) {
    throw new Error(`${path} must be a JSON array`);
  }
  return value;
}

function copyTooling(root: string): void {
  for (const dir of ['git', 'vitest']) {
    cpSync(join(process.cwd(), 'tooling', dir), join(root, 'tooling', dir), {
      recursive: true,
      filter: (source) => !/\.(test|fixture)\.ts$/u.test(source),
    });
  }
}

function writeStubVitest(root: string, exitCode: number): void {
  const path = writeFile(
    root,
    join('node_modules', '.bin', 'vitest'),
    `#!/usr/bin/env node
const fs = require('node:fs');
fs.writeFileSync('env.json', JSON.stringify(process.env));
fs.writeFileSync('args.json', JSON.stringify(process.argv.slice(2)));
process.exitCode = ${exitCode};
`,
  );
  chmodSync(path, 0o755);
}

export function stubRoot(exitCode: number): string {
  const root = fakeRoot();
  copyTooling(root);
  writeStubVitest(root, exitCode);
  return root;
}

export function toolingOnlyRoot(): string {
  const root = fakeRoot();
  copyTooling(root);
  return root;
}

export function realRunnerRoot(): string {
  const root = fakeRoot();
  copyTooling(root);
  copyFileSync(join(process.cwd(), 'vitest.config.ts'), join(root, 'vitest.config.ts'));
  writeFile(root, 'package.json', '{"type":"module"}\n');
  linkNodeBin(root, 'vitest');
  linkNodeModule(root, 'vitest');
  linkNodeModule(root, 'vite');
  return root;
}

function scriptOf(name: string): string {
  const raw = readJsonRecord(join(process.cwd(), 'package.json'));
  if (!isRecord(raw.scripts)) {
    throw new Error('package.json has no scripts');
  }
  const script = raw.scripts[name];
  if (typeof script !== 'string') {
    throw new Error(`package.json has no script: ${name}`);
  }
  return script;
}

export function runPackageScript(
  root: string,
  name: string,
  args: readonly string[],
  env: NodeJS.ProcessEnv,
): ScriptRunResult {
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

export function runVitestCli(
  root: string,
  args: readonly string[],
  env: NodeJS.ProcessEnv = process.env,
): ScriptRunResult {
  const result = spawnSync(process.execPath, ['tooling/vitest/index.ts', ...args], {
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
