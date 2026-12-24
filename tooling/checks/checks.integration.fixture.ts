/**
 * `tooling/checks/checks.integration.test.ts` が使う共有データ、一時ツリーの helper、表示の印と行を作る補助。
 */
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { writeFile, writeJson } from '../test-support/file-tree.fixture.ts';
import { aDirective, aReason, anAllow } from './test-support/checks.fixture.ts';

export const WARN_WORD = '骨';
export const ERROR_WORD = '雛形';

const JA_SCRIPT = join(process.cwd(), 'tooling', 'checks', 'ja-check', 'index.ts');

export interface JaCheckConfig {
  readonly error: Readonly<Record<string, string>>;
  readonly warn: Readonly<Record<string, string>>;
  readonly exception: readonly string[];
  readonly exclude: readonly string[];
}

export type JaTestConfig = JaCheckConfig;

export interface JaRunOut {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
}

export function runJa(root: string, args: readonly string[]): JaRunOut {
  const result = spawnSync('node', [JA_SCRIPT, ...args], { encoding: 'utf8', cwd: root });
  return { status: result.status ?? -1, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}

export function writeJaConfig(root: string, value: unknown): void {
  writeJson(root, join('tooling', 'config', 'ja-check.json'), value);
}

/** 実 tsc のテスト用 tsconfig.json の中身を作る。 */
export function typecheckTestConfig(options: { readonly noEmit?: boolean } = {}): string {
  return `${JSON.stringify(
    {
      compilerOptions: {
        target: 'ESNext',
        module: 'ESNext',
        moduleResolution: 'Bundler',
        strict: true,
        ...(options.noEmit ? { noEmit: true } : {}),
        skipLibCheck: true,
        types: [],
      },
    },
    null,
    2,
  )}\n`;
}

export function validJaConfig(): JaTestConfig {
  return {
    error: { [ERROR_WORD]: 'replacement-error' },
    warn: { [WARN_WORD]: 'replacement-warn' },
    exception: [],
    exclude: [],
  };
}

export const JA_HEADER_1 =
  'ja-check: Report to the owner. warn needs judgement (commit continues); error must be fixed (commit stops).';
export const JA_HEADER_2 = 'ja-check: Replacements are ideas; judge by context and content.';

export const SUPPRESSION_HEADER_1 =
  'suppression-check: Report to the owner. A suppressed rule is a bypass unless the whitelist and the Reason line allow it.';
export const SUPPRESSION_HEADER_2 =
  'suppression-check: Fix the code, or ask the owner to allow it.';

export const FORMAT_CONFIG = `${JSON.stringify(
  {
    printWidth: 100,
    tabWidth: 2,
    useTabs: false,
    semi: true,
    singleQuote: true,
    jsxSingleQuote: true,
    trailingComma: 'all',
    bracketSpacing: true,
    arrowParens: 'always',
    insertFinalNewline: true,
    ignorePatterns: ['ignored.yaml'],
  },
  null,
  2,
)}\n`;

export function writeAllow(root: string, entries: unknown): void {
  writeJson(root, join('tooling', 'config', 'suppression-check.json'), {
    allow: entries,
  });
}

export function writeAllowedTree(root: string): void {
  writeAllow(root, [anAllow('a.ts')]);
  writeFile(
    root,
    'a.ts',
    `${aReason()}\n// ${aDirective({ tool: 'eslint', scope: 'next-line' })}\n`,
  );
}

export function writeViolationTree(root: string): void {
  writeAllow(root, []);
  writeFile(root, 'a.ts', `// ${aDirective({ tool: 'eslint', scope: 'next-line' })}\n`);
}

export function writeTwoViolations(root: string): void {
  writeViolationTree(root);
  writeFile(root, 'b.ts', `// ${aDirective({ tool: 'tsc', scope: 'next-line' })}\n`);
}

/** 表示の印: 成功 */
export const OK = 'ok';

/** 表示の印: 失敗 */
export const FAILED = 'failed';

/** `<name>: <status>` の形を作る */
export function statusLine(name: string, status: string): string {
  return `${name}: ${status}`;
}
