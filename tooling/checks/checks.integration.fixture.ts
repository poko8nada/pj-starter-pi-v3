/**
 * `tooling/checks/checks.integration.test.ts` が使う共有データと一時ツリーの helper。
 */
import { join } from 'node:path';
import { writeFile, writeJson } from '../../test/scripts.fixture.ts';
import { aDirective, aReason, anAllow } from '../../test/checks.fixture.ts';

export const WARN_WORD = '骨';
export const ERROR_WORD = '雛形';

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
