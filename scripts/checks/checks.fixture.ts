/**
 * `scripts/checks/` のテストと `scripts/checks.integration.test.ts` が使うテストデータ。
 *
 * - `writeScopes(root, scopes)` は `scripts/checks/scopes.json` を書く。
 * - `aDirective` は抑制ディレクティブの中身、`aReason` は `Reason:` の行、`anAllow` は allow の 1 項目を作る。
 *
 * 何をしないか
 * - 書き込むのは、与えられた root の下だけ。プロセスもソケットも開かない。
 * - テストの外から呼ばれても、拒否せず、待ち続けずに返る。
 */
import { join } from 'node:path';
import { writeJson } from '../../test/scripts.fixture.ts';

/** 抑制ディレクティブを出すツール */
export type SuppressionTool = 'eslint' | 'oxlint' | 'biome' | 'tsc';

/** 抑制ディレクティブの範囲 */
export type SuppressionScope = 'file' | 'block' | 'line' | 'next-line';

/** 抑制ディレクティブの材料 */
export interface SuppressionParts {
  readonly tool: SuppressionTool;
  readonly scope: SuppressionScope;
  readonly rules?: readonly string[];
  readonly value?: string;
  readonly reason?: string;
}

/** allow の 1 項目 */
export interface AllowEntry {
  readonly path: string;
  readonly rules: readonly string[];
}

const OX_ESLINT_SUFFIX = {
  eslint: { block: '', line: '-line', 'next-line': '-next-line' },
  oxlint: { block: '', line: '-line', 'next-line': '-next-line' },
} as const;

const BIOME_NAME = {
  file: 'biome-ignore-all',
  block: 'biome-ignore-start',
  'next-line': 'biome-ignore',
} as const;

export function writeScopes(root: string, scopes: readonly string[]): void {
  writeJson(root, join('scripts', 'checks', 'scopes.json'), scopes);
}

/** 抑制ディレクティブの中身を作る（コメント記号は付けない） */
export function aDirective(parts: SuppressionParts): string {
  const rules = parts.rules ?? ['max-params'];
  const reason = parts.reason ?? 'x';
  switch (parts.tool) {
    case 'tsc':
      if (parts.scope === 'next-line') {
        return '@ts-expect-error';
      }
      if (parts.scope === 'file') {
        return '@ts-nocheck';
      }
      throw new Error(`${parts.scope} is not a tsc scope`);
    case 'biome': {
      if (parts.scope === 'line') {
        throw new Error('biome has no line scope');
      }
      const rule = rules[0] ?? '';
      const target = parts.value === undefined ? rule : `${rule}(${parts.value})`;
      return `${BIOME_NAME[parts.scope]} ${target}: ${reason}`;
    }
    case 'eslint':
    case 'oxlint': {
      if (parts.scope === 'file') {
        throw new Error(`${parts.tool} has no file scope`);
      }
      const list = rules.length === 0 ? '' : ` ${rules.join(', ')}`;
      return `${parts.tool}-disable${OX_ESLINT_SUFFIX[parts.tool][parts.scope]}${list} -- ${reason}`;
    }
  }
  const exhaustive: never = parts.tool;
  return exhaustive;
}

/** `Reason:` の行を作る */
export function aReason(text = 'owner approved'): string {
  return `// Reason: ${text}`;
}

/** allow の 1 項目を作る */
export function anAllow(path: string, rules: readonly string[] = ['max-params']): AllowEntry {
  return { path, rules };
}
