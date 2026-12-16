/**
 * `scripts/checks/` の各チェックのテストと `scripts/checks/checks.integration.test.ts` が使うテストデータ。
 *
 * - `aDirective` は抑制ディレクティブの中身、`aReason` は `Reason:` の行、`anAllow` は allow の 1 項目を作る。
 *
 * 何をしないか
 * - ファイルを書かない。プロセスもソケットも開かない。
 * - テストの外から呼ばれても、拒否せず、待ち続けずに返る。
 */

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

/** 抑制ディレクティブの中身を作る（コメント記号は付けない） */
export function aDirective(parts: SuppressionParts): string {
  const rules = parts.rules ?? ['max-params'];
  const reason = parts.reason ?? 'x';
  let directive: string;
  switch (parts.tool) {
    case 'tsc':
      if (parts.scope === 'next-line') {
        directive = '@ts-expect-error';
        break;
      }
      if (parts.scope === 'file') {
        directive = '@ts-nocheck';
        break;
      }
      throw new Error(`${parts.scope} is not a tsc scope`);
    case 'biome': {
      if (parts.scope === 'line') {
        throw new Error('biome has no line scope');
      }
      const rule = rules[0] ?? '';
      const target = parts.value === undefined ? rule : `${rule}(${parts.value})`;
      directive = `${BIOME_NAME[parts.scope]} ${target}: ${reason}`;
      break;
    }
    case 'eslint':
    case 'oxlint': {
      if (parts.scope === 'file') {
        throw new Error(`${parts.tool} has no file scope`);
      }
      const list = rules.length === 0 ? '' : ` ${rules.join(', ')}`;
      directive = `${parts.tool}-disable${OX_ESLINT_SUFFIX[parts.tool][parts.scope]}${list} -- ${reason}`;
      break;
    }
  }
  return directive;
}

/** `Reason:` の行を作る */
export function aReason(text = 'owner approved'): string {
  return `// Reason: ${text}`;
}

/** allow の 1 項目を作る */
export function anAllow(path: string, rules: readonly string[] = ['max-params']): AllowEntry {
  return { path, rules };
}
