/**
 * `starter/sync/index.test.ts` が使う同期設定の書き込み、一時ツリーの準備、CLI 実行、表示行の補助。
 *
 * 何をするか
 * - `writeSyncConfig` と `makePair` は一時プロジェクトと一時スターターを用意する。
 * - `runCli` は `main` を呼び、標準出力と標準エラーを集める。
 * - 表示の区画名・説明・行の形は同期のテストだけで使う。
 *
 * 何をしないか
 * - 書き込みは渡されたルートの下だけに行う。プロセスもソケットも開かない。
 * - `file-tree.fixture.ts` を読み込み、その先の `temp-dir.fixture.ts` が `vitest` の
 *   `afterEach` を使うため、テストの外で読むと読み込みの時点で拒否される。hang はしない。
 */
import { chmodSync, mkdirSync, readFileSync, readdirSync, readlinkSync } from 'node:fs';
import { join } from 'node:path';
import { vi } from 'vitest';
import { fakeRoot, writeFile, writeJson } from '../../tooling/test-support/file-tree.fixture.ts';
import { main } from './index.ts';

/** 同期の方向 */
export type Direction = 'pull' | 'push';

/** 両方向の並び */
export const DIRECTIONS = ['pull', 'push'] as const;

/** 同期元・同期先の組 */
export interface Pair {
  readonly product: string;
  readonly origin: string;
  readonly direction: Direction;
  readonly from: string;
  readonly to: string;
}

/** CLI の実行結果 */
export interface RunOut {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
}

/** リポジトリの既定の方向別対象 */
export interface DefaultTargets {
  readonly pull: readonly string[];
  readonly push: readonly string[];
}

/** 区画の名: 写す物 */
export const COPY = 'copy';

/** 区画の名: 見つからなかった物 */
export const MISSING = 'missing';

/** 区画の名: 完了した物 */
export const COPIED = 'copied';

/** missing の説明 */
export const MISSING_NOTE = 'these patterns matched nothing in the source.';

/** copy の説明 */
export const COPY_NOTE = 'these files are new or different and will be copied.';

/** copied の説明 */
export const COPIED_NOTE = 'these files were copied.';

/** 不足でコピーを中止したときの行 */
export const NOT_COPIED_LINE = 'not copied: sync stopped because some patterns matched nothing.';

/** dry-run で実行を案内する行 */
export const DRY_RUN_LINE = 'dry run. Add --run to copy.';

/** `starter` の既定対象に含まれる転送用パッケージ定義 */
export const ASSISTANT = '.pi/config/assistant.json';

const DEFAULT_SOURCE_FILES: readonly (readonly [string, string])[] = [
  ['.pi/extensions/example.ts', 'extension\n'],
  ['.pi/package.json', '{"name":"origin"}\n'],
  ['.pi/skills/work/SKILL.md', 'skill\n'],
  ['.pi/test-support/shared.fixture.ts', 'shared\n'],
  [ASSISTANT, '{"source":"starter"}\n'],
  ['tooling/tool.ts', 'tool\n'],
  ['starter/keep.txt', 'keep\n'],
  ['issue/management/tool.ts', 'management\n'],
  ['issue/mutation-check/tool.ts', 'mutation\n'],
  ['rules/work.rules.md', 'rules\n'],
];

const UNTARGETED_FILES: readonly (readonly [string, string])[] = [
  ['AGENTS.md', 'agents\n'],
  ['lefthook.yaml', 'hook\n'],
  ['.pi/config/preset.json', 'preset\n'],
  ['tooling/config/ja-check.json', 'ja\n'],
  ['starter/config/other.json', 'other\n'],
];

/** 既定の対象からコピーされるパス（pull の assistant.json を除く） */
export const DEFAULT_PATHS = DEFAULT_SOURCE_FILES.map(([rel]) => rel)
  .filter((rel) => rel !== ASSISTANT)
  .toSorted();

/** 既定の pull でコピーされるパス */
export const PULL_PATHS = [...DEFAULT_PATHS, ASSISTANT].toSorted();

/** 既定の対象外のファイル */
export const UNTARGETED_PATHS = UNTARGETED_FILES.map(([rel]) => rel);

/** `<name> (<count>):` の形を作る */
export function countLine(name: string, count: number): string {
  return `${name} (${count}):`;
}

/** `  <value>` の形を作る */
export function indented(value: string): string {
  return `  ${value}`;
}

/** `pull: <from> → <to>` の形を作る */
export function pullLine(from: string, to: string): string {
  return `pull: ${from} → ${to}`;
}

/** `push: <from> → <to>` の形を作る */
export function pushLine(from: string, to: string): string {
  return `push: ${from} → ${to}`;
}

/** `same: <target>` の形を作る */
export function sameLine(target: string): string {
  return `same: ${target}`;
}

/** `install: <target> — run ...` の形を作る */
export function installLine(target: string, at: string): string {
  return `install: ${target} — run \`pnpm install\` at ${at} after copying.`;
}

/** 同期設定を `starter/config/sync.json` に書く */
export function writeSyncConfig(root: string, config: unknown): void {
  writeJson(root, 'starter/config/sync.json', config);
}

/** 一時プロジェクトと一時スターターを作り、方向に応じた同期元・同期先を返す */
export function makePair(direction: Direction): Pair {
  const product = fakeRoot();
  const origin = fakeRoot();
  const from = direction === 'pull' ? origin : product;
  const to = direction === 'pull' ? product : origin;
  return { product, origin, direction, from, to };
}

/** テストする方向だけに対象を設定する */
export function configure(pair: Pair, patterns: readonly string[]): void {
  writeSyncConfig(pair.product, {
    starter: pair.origin,
    pull: pair.direction === 'pull' ? [...patterns] : [],
    push: pair.direction === 'push' ? [...patterns] : [],
  });
}

/** `main` を呼び、ログを標準出力と標準エラーに分けて集める */
export function runCli(product: string, args: readonly string[], home: string = product): RunOut {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const log = vi.spyOn(console, 'log').mockImplementation((...values: unknown[]) => {
    stdout.push(values.map(String).join(' '));
  });
  const error = vi.spyOn(console, 'error').mockImplementation((...values: unknown[]) => {
    stderr.push(values.map(String).join(' '));
  });
  try {
    return {
      status: main(args, home, product),
      stdout: stdout.join('\n'),
      stderr: stderr.join('\n'),
    };
  } finally {
    log.mockRestore();
    error.mockRestore();
  }
}

/** ツリーの中身を、ディレクトリ・リンク・ファイル内容の組で写す */
export function snapshotTree(root: string): Readonly<Record<string, string>> {
  const out: Record<string, string> = {};
  const walk = (current: string, prefix: string): void => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const rel = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
      const full = join(current, entry.name);
      if (entry.isSymbolicLink()) {
        out[rel] = `link:${readlinkSync(full)}`;
      } else if (entry.isDirectory()) {
        out[`${rel}/`] = '<dir>';
        walk(full, rel);
      } else if (entry.isFile()) {
        out[rel] = readFileSync(full, 'utf8');
      }
    }
  };
  walk(root, '');
  return out;
}

function isStringArray(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

/** リポジトリの `starter/config/sync.json` から既定の方向別対象を読む */
export function defaultTargets(): DefaultTargets {
  const parsed: unknown = JSON.parse(
    readFileSync(join(process.cwd(), 'starter', 'config', 'sync.json'), 'utf8'),
  );
  if (
    typeof parsed !== 'object' ||
    parsed === null ||
    !('pull' in parsed) ||
    !('push' in parsed) ||
    !isStringArray(parsed.pull) ||
    !isStringArray(parsed.push)
  ) {
    throw new Error('unexpected default sync configuration');
  }
  return { pull: parsed.pull, push: parsed.push };
}

/** 既定の対象のファイルと対象外のファイルをルートに書く */
export function writeDefaultSource(root: string): void {
  for (const [rel, content] of [...DEFAULT_SOURCE_FILES, ...UNTARGETED_FILES]) {
    writeFile(root, rel, content);
  }
}

/** ファイル書き込みの失敗を起こせる権限があるか */
export function canCheckPermissions(): boolean {
  return !(typeof process.getuid === 'function' && process.getuid() === 0);
}

/** パッケージのコピー後に別ファイルのコピーが失敗する組を用意する */
export function preparePackageFailure(direction: Direction): {
  readonly pair: Pair;
  readonly readonlyDir: string;
} {
  const pair = makePair(direction);
  configure(pair, ['.pi/package.json', 'tooling']);
  writeFile(pair.from, '.pi/package.json', '{"name":"x"}\n');
  writeFile(pair.from, 'tooling/a.txt', 'A\n');
  writeFile(pair.from, 'tooling/dir/b.txt', 'B\n');
  const readonlyDir = join(pair.to, 'tooling', 'dir');
  mkdirSync(readonlyDir, { recursive: true });
  chmodSync(readonlyDir, 0o555);
  return { pair, readonlyDir };
}
