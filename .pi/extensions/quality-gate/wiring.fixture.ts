import { readFileSync, writeFileSync } from 'node:fs';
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
  readonly setScript: (script: string, response: ScriptResponse) => void;
  readonly calls: readonly ExecCall[];
  readonly typecheckTargets: readonly string[];
  readonly scripts: () => string[];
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
  readonly setScript: (script: string, response: ScriptResponse) => void;
  readonly scripts: () => string[];
}

function toolName(command: string, args: readonly string[]): string {
  const name = basename(command);
  if (name === 'oxlint') {
    return args.includes('--fix') ? 'lint:fix' : 'lint';
  }
  if (name === 'oxfmt') {
    return args.includes('--check') ? 'format:check' : 'format';
  }
  if (name === 'tsc') {
    return 'typecheck:staged';
  }
  return name;
}

function execResult(result: ScriptResult): ExecResult {
  return { ...result, killed: result.killed ?? false, truncated: result.truncated ?? false };
}

function readTypecheckTargets(command: string, args: readonly string[], out: string[]): void {
  if (basename(command) !== 'tsc') {
    return;
  }
  const at = args.indexOf('-p');
  const configPath = at >= 0 ? args[at + 1] : undefined;
  if (configPath === undefined) {
    return;
  }
  const parsed: unknown = JSON.parse(readFileSync(configPath, 'utf8'));
  if (typeof parsed !== 'object' || parsed === null || !('files' in parsed)) {
    return;
  }
  const files = parsed.files;
  if (Array.isArray(files)) {
    out.push(...files.map(String));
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

function createPiFake(git: GatePort['git'], calls: ExecCall[], sent: SentMessage[]): PiFake {
  const overrides = new Map<string, ScriptResponse>();
  const typecheckTargets: string[] = [];
  const pi: GatePort = {
    exec: (command, args) => {
      calls.push({ command, args });
      readTypecheckTargets(command, args, typecheckTargets);
      const response = overrides.get(toolName(command, args)) ?? {
        code: 0,
        stdout: '',
        stderr: '',
      };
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
    setScript: (script, response) => {
      overrides.set(script, response);
    },
    scripts: () =>
      calls
        .filter((call) => call.command !== 'git')
        .map((call) => toolName(call.command, call.args)),
  };
}

export function wiringSetup(): WiringSetup {
  const dir = tempDir();
  writeFileSync(join(dir, 'tsconfig.json'), '{}\n');
  const calls: ExecCall[] = [];
  const notified: { message: string; type: string | undefined }[] = [];
  const sent: SentMessage[] = [];
  const gitFake = createGitFake(dir, calls);
  const piFake = createPiFake(gitFake.git, calls, sent);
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
    setScript: piFake.setScript,
    calls,
    typecheckTargets: piFake.typecheckTargets,
    scripts: piFake.scripts,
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
