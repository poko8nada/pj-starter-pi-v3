/**
 * ハーネス設定ファイルを偽ルートに書く、複数 feature のテスト用 fixture。
 *
 * 何をするか
 * - `harnessConfigText` は設定の全文を作る。
 * - `writeHarnessConfig` は所有者の `configPath(root)` に本文を書く。
 * - `writeSyncConfig` は `sync` だけを指定した本文を書く。
 *
 * 何をしないか
 * - 書く先は渡された root の下だけ。プロセスもソケットも開かない。
 */
import { writeFileSync } from 'node:fs';
import { configPath, type Mode } from '../harness.config.ts';

export interface HarnessConfigOptions {
  readonly mode?: Mode;
  readonly harness?: {
    readonly dirs: readonly string[];
    readonly files: readonly string[];
  };
  readonly sync?: {
    readonly starter: string;
    readonly copy: readonly string[];
    readonly push: readonly string[];
  };
}

const DEFAULT_HARNESS = { dirs: ['.pi'], files: ['lib/git-env.mjs'] } as const;
const DEFAULT_SYNC = { starter: '~/starter', copy: ['.pi'], push: ['.pi'] } as const;

/** テスト用の共通設定の全文 */
export function harnessConfigText(options: HarnessConfigOptions = {}): string {
  const mode = options.mode ?? 'starter';
  const harness = options.harness ?? DEFAULT_HARNESS;
  const sync = options.sync ?? DEFAULT_SYNC;
  return [
    'export default {',
    `  mode: '${mode}',`,
    `  harness: ${JSON.stringify(harness)},`,
    `  sync: ${JSON.stringify(sync)},`,
    '};',
    '',
  ].join('\n');
}

/** 偽ルートの `harness.config.ts` に本文を書く */
export function writeHarnessConfig(root: string, text: string = harnessConfigText()): void {
  writeFileSync(configPath(root), text);
}

/** 偽ルートの `harness.config.ts` に `sync` だけを指定した本文を書く */
export function writeSyncConfig(root: string, sync: unknown): void {
  writeFileSync(
    configPath(root),
    [
      'export default {',
      "  mode: 'starter',",
      '  harness: { dirs: [], files: [] },',
      `  sync: ${JSON.stringify(sync)},`,
      '};',
      '',
    ].join('\n'),
  );
}
