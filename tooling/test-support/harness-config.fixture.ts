/**
 * ハーネス設定ファイルを偽ルートに書く、複数 feature のテスト用 fixture。
 *
 * 何をするか
 * - `harnessConfigText` は設定の全文を作る。
 * - `writeHarnessConfig` は所有者の `configPath(root)` に本文を書く。
 *
 * 何をしないか
 * - 書く先は渡された root の下だけ。プロセスもソケットも開かない。
 */
import { writeFileSync } from 'node:fs';
import { configPath, type HarnessRange, type Mode } from '../../harness.config.ts';

export interface HarnessConfigOptions {
  readonly mode?: Mode;
  readonly harness?: HarnessRange;
}

const DEFAULT_HARNESS = { dirs: ['.pi'], files: ['tooling/git/index.ts'] } as const;

/** テスト用の共通設定の全文 */
export function harnessConfigText(options: HarnessConfigOptions = {}): string {
  const mode = options.mode ?? 'starter';
  const harness = options.harness ?? DEFAULT_HARNESS;
  return [
    'export default {',
    `  mode: '${mode}',`,
    `  harness: ${JSON.stringify(harness)},`,
    '};',
    '',
  ].join('\n');
}

/** 偽ルートの `harness.config.ts` に本文を書く */
export function writeHarnessConfig(root: string, text: string = harnessConfigText()): void {
  writeFileSync(configPath(root), text);
}
