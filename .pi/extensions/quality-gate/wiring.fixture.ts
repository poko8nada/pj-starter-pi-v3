import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import type {
  AgentActivityOutcome,
  ExecResult,
  SessionBoundaryDraft,
} from '@earendil-works/pi-coding-agent';
import { tempDir } from '../../../tooling/test-support/temp-dir.fixture.ts';
import {
  createQualityGateWiring,
  type AgentEndInput,
  type GateCtx,
  type GatePort,
  type GateWiring,
  type TurnEndInput,
} from './index.ts';

interface ExecCall {
  readonly command: string;
  readonly args: readonly string[];
}

export interface ScriptResult {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly killed?: boolean;
  readonly truncated?: boolean;
}

export type ScriptResponse = ScriptResult | (() => ScriptResult);

interface SentMessage {
  readonly content: string;
  readonly attempt: number | undefined;
  readonly triggerTurn: boolean | undefined;
  readonly deliverAs: string | undefined;
}

export interface WiringSetup {
  readonly wiring: GateWiring;
  readonly ctx: GateCtx;
  readonly dir: string;
  readonly file: (name: string, content?: string) => string;
  readonly write: (name: string, content: string) => void;
  readonly setStatus: (paths: readonly string[]) => void;
  readonly breakGit: () => void;
  readonly setIgnored: (paths: readonly string[]) => void;
  readonly setIgnoredFailure: () => void;
  readonly setToolResult: (tool: string, response: ScriptResponse) => void;
  readonly setToolResults: (tool: string, responses: readonly ScriptResponse[]) => void;
  readonly calls: readonly ExecCall[];
  readonly typecheckTargets: readonly string[];
  readonly scripts: () => string[];
  readonly toolCalls: (tool: string) => readonly ExecCall[];
  readonly notified: { readonly message: string; readonly type: string | undefined }[];
  readonly sent: readonly SentMessage[];
}

interface GitFake {
  readonly git: GatePort['git'];
  readonly breakGit: () => void;
  readonly setStatus: (paths: readonly string[]) => void;
  readonly setIgnored: (paths: readonly string[]) => void;
  readonly setIgnoredFailure: () => void;
}

interface PiFake {
  readonly pi: GatePort;
  readonly typecheckTargets: readonly string[];
  readonly setToolResult: (tool: string, response: ScriptResponse) => void;
  readonly setToolResults: (tool: string, responses: readonly ScriptResponse[]) => void;
  readonly scripts: () => string[];
  readonly toolCalls: (tool: string) => readonly ExecCall[];
}

const TYPECHECK_LOG = '.typecheck-targets.log';

function execResult(result: ScriptResult): ExecResult {
  return { ...result, killed: result.killed ?? false, truncated: result.truncated ?? false };
}

function installTscStub(dir: string): void {
  const bin = join(dir, 'node_modules', '.bin');
  mkdirSync(bin, { recursive: true });
  const path = join(bin, 'tsc');
  const log = join(dir, TYPECHECK_LOG);
  writeFileSync(
    path,
    `#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const at = process.argv.indexOf('-p');
if (at >= 0) {
  const config = JSON.parse(fs.readFileSync(process.argv[at + 1], 'utf8'));
  const files = Array.isArray(config.files) ? config.files : [];
  const lines = files.map((file) => path.basename(String(file)) + '\\n').join('');
  fs.appendFileSync(${JSON.stringify(log)}, lines);
}
process.exit(0);
`,
  );
  chmodSync(path, 0o755);
}

function readTypecheckLog(dir: string): readonly string[] {
  try {
    return readFileSync(join(dir, TYPECHECK_LOG), 'utf8').trim().split('\n').filter(Boolean);
  } catch {
    return [];
  }
}

function attemptOf(details: unknown): number | undefined {
  if (typeof details !== 'object' || details === null || !('attempt' in details)) {
    return undefined;
  }
  return typeof details.attempt === 'number' ? details.attempt : undefined;
}

function sentOf(
  message: { readonly content: unknown; readonly details?: unknown },
  options: { readonly triggerTurn?: boolean; readonly deliverAs?: string } | undefined,
): SentMessage | null {
  if (typeof message.content !== 'string') {
    return null;
  }
  return {
    content: message.content,
    attempt: attemptOf(message.details),
    triggerTurn: options?.triggerTurn,
    deliverAs: options?.deliverAs,
  };
}

function createGitFake(dir: string, calls: ExecCall[]): GitFake {
  let statusPaths: readonly string[] = [];
  let broken = false;
  let ignoredPaths = new Set<string>();
  let ignoreFailed = false;
  const git: GatePort['git'] = {
    changedFiles: () => {
      calls.push({ command: 'git', args: ['changedFiles'] });
      if (broken) {
        return Promise.resolve({ kind: 'failed', reason: 'git failed' });
      }
      return Promise.resolve({
        kind: 'listed',
        files: statusPaths.map((path) => join(dir, path)),
      });
    },
    ignoredPaths: (_cwd, paths) => {
      calls.push({ command: 'git', args: ['ignoredPaths', ...paths] });
      if (ignoreFailed) {
        return Promise.resolve({ kind: 'failed', reason: 'ignore failed' });
      }
      return Promise.resolve({
        kind: 'checked',
        ignored: paths.filter((path) => ignoredPaths.has(path)),
      });
    },
  };
  return {
    git,
    breakGit: () => {
      broken = true;
    },
    setStatus: (paths) => {
      statusPaths = paths;
    },
    setIgnored: (paths) => {
      ignoredPaths = new Set(paths.map((path) => join(dir, path)));
    },
    setIgnoredFailure: () => {
      ignoreFailed = true;
    },
  };
}

function createPiFake(
  dir: string,
  git: GatePort['git'],
  calls: ExecCall[],
  sent: SentMessage[],
): PiFake {
  const queues = new Map<string, readonly ScriptResponse[]>();
  const indices = new Map<string, number>();
  const typecheckTargets: string[] = [];
  const nextResponse = (tool: string): ScriptResponse => {
    const responses = queues.get(tool);
    if (responses === undefined || responses.length === 0) {
      return { code: 0, stdout: '', stderr: '' };
    }
    const index = indices.get(tool) ?? 0;
    const response = responses[Math.min(index, responses.length - 1)] ?? {
      code: 0,
      stdout: '',
      stderr: '',
    };
    indices.set(tool, index + 1);
    return response;
  };
  const pi: GatePort = {
    exec: (command, args, options) => {
      calls.push({ command, args });
      const tool = basename(command);
      if (tool === 'tsc') {
        spawnSync(command, args, { cwd: options?.cwd, encoding: 'utf8' });
        typecheckTargets.splice(0, typecheckTargets.length, ...readTypecheckLog(dir));
      }
      const response = nextResponse(tool);
      const result = typeof response === 'function' ? response() : response;
      return Promise.resolve(execResult(result));
    },
    git,
    sendMessage: (message, options) => {
      const item = sentOf(message, options);
      if (item !== null) {
        sent.push(item);
      }
    },
  };
  return {
    pi,
    typecheckTargets,
    setToolResult: (tool, response) => {
      queues.set(tool, [response]);
      indices.set(tool, 0);
    },
    setToolResults: (tool, responses) => {
      queues.set(tool, responses);
      indices.set(tool, 0);
    },
    scripts: () =>
      calls.filter((call) => call.command !== 'git').map((call) => basename(call.command)),
    toolCalls: (tool) =>
      calls.filter((call) => call.command !== 'git' && basename(call.command) === tool),
  };
}

export function wiringSetup(): WiringSetup {
  const dir = tempDir();
  writeFileSync(join(dir, 'tsconfig.json'), '{}\n');
  installTscStub(dir);
  const calls: ExecCall[] = [];
  const notified: { message: string; type: string | undefined }[] = [];
  const sent: SentMessage[] = [];
  const gitFake = createGitFake(dir, calls);
  const piFake = createPiFake(dir, gitFake.git, calls, sent);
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
    wiring: createQualityGateWiring(piFake.pi),
    ctx,
    dir,
    file: (name, content = 'x\n') => {
      const path = join(dir, name);
      writeFileSync(path, content);
      return path;
    },
    write: (name, content) => {
      writeFileSync(join(dir, name), content);
    },
    setStatus: gitFake.setStatus,
    breakGit: gitFake.breakGit,
    setIgnored: gitFake.setIgnored,
    setIgnoredFailure: gitFake.setIgnoredFailure,
    setToolResult: piFake.setToolResult,
    setToolResults: piFake.setToolResults,
    calls,
    typecheckTargets: piFake.typecheckTargets,
    scripts: piFake.scripts,
    toolCalls: piFake.toolCalls,
    notified,
    sent,
  };
}

export function turnEnd(
  entries: readonly SessionBoundaryDraft[] = [],
  outcome: AgentActivityOutcome = 'completed',
): TurnEndInput {
  return { outcome, entries };
}

export function agentEnd(stopReason = 'stop'): AgentEndInput {
  return { messages: [{ role: 'assistant', stopReason }] };
}
