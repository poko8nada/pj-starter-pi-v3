import { chmodSync, existsSync, mkdirSync, readFileSync, symlinkSync, utimesSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fakeRoot, writeFile } from '../../tooling/test-support/file-tree.fixture.ts';
import {
  ASSISTANT,
  COPIED,
  DIRECTIONS,
  COPIED_NOTE,
  COPY,
  COPY_NOTE,
  DEFAULT_PATHS,
  DRY_RUN_LINE,
  MISSING,
  MISSING_NOTE,
  NOT_COPIED_LINE,
  PULL_PATHS,
  UNTARGETED_PATHS,
  canCheckPermissions,
  configure,
  countLine,
  defaultTargets,
  indented,
  installLine,
  makePair,
  preparePackageFailure,
  pullLine,
  pushLine,
  runCli,
  sameLine,
  snapshotTree,
  writeDefaultSource,
  writeSyncConfig,
} from './sync.fixture.ts';
import type { RunOut } from './sync.fixture.ts';
function capture(...roots: readonly string[]): readonly Readonly<Record<string, string>>[] {
  return roots.map((root) => snapshotTree(root));
}
function expectUnchanged(
  roots: readonly string[],
  before: readonly Readonly<Record<string, string>>[],
): void {
  for (const [index, root] of roots.entries()) {
    expect(snapshotTree(root)).toEqual(before[index]);
  }
}
function successLines(result: RunOut): readonly string[] {
  expect(result.status).toBe(0);
  expect(result.stderr).toBe('');
  return result.stdout.split('\n');
}
function failureLines(result: RunOut): readonly string[] {
  expect(result.status).toBe(1);
  expect(result.stderr).toBe('');
  return result.stdout.split('\n');
}
function expectSection(
  lines: readonly string[],
  name: string,
  note: string,
  values: readonly string[],
): void {
  expect(lines).toContain(`${countLine(name, values.length)} ${note}`);
  for (const value of values) {
    expect(lines).toContain(indented(value));
  }
}
function expectFailedAt(lines: readonly string[], path: string): void {
  expect(lines.some((line) => line.startsWith(`failed: ${path} — `))).toBe(true);
}
function expectRejected(
  product: string,
  args: readonly string[],
  pattern: RegExp,
  roots: readonly string[],
): RunOut {
  const before = capture(...roots);
  const result = runCli(product, args);
  expect(result.status).toBe(1);
  expect(result.stdout).toBe('');
  expect(result.stderr).toMatch(pattern);
  expectUnchanged(roots, before);
  return result;
}
describe('同期の既定の対象と計画', () => {
  it.each(DIRECTIONS)(
    '既定の %s 計画 → 方向・対象・install 案内を示し、両側を変えない',
    (direction) => {
      const pair = makePair(direction);
      const targets = defaultTargets();
      writeDefaultSource(pair.from);
      writeSyncConfig(pair.product, {
        starter: pair.origin,
        pull: targets.pull,
        push: targets.push,
      });
      const roots = [pair.from, pair.to];
      const before = capture(...roots);
      const lines = successLines(runCli(pair.product, [direction]));
      expect(lines[0]).toBe(
        direction === 'pull'
          ? pullLine(pair.origin, pair.product)
          : pushLine(pair.product, pair.origin),
      );
      expect(lines).toContain('missing: none');
      const expected = direction === 'pull' ? PULL_PATHS : DEFAULT_PATHS;
      expectSection(lines, COPY, COPY_NOTE, expected);
      for (const rel of UNTARGETED_PATHS) {
        expect(lines).not.toContain(indented(rel));
      }
      if (direction === 'pull') {
        expect(lines).toContain(indented(ASSISTANT));
      } else {
        expect(lines).not.toContain(indented(ASSISTANT));
      }
      expect(lines).toContain(DRY_RUN_LINE);
      expect(lines).toContain(installLine('.pi', pair.to));
      expectUnchanged(roots, before);
    },
  );
  it.each(DIRECTIONS)(
    '%s の方向別設定に初期提供ファイルを追加 → 追加した方向だけ対象になる',
    (direction) => {
      const pair = makePair(direction);
      const targets = defaultTargets();
      writeDefaultSource(pair.from);
      const pull = direction === 'pull' ? [...targets.pull, 'AGENTS.md'] : targets.pull;
      const push = direction === 'push' ? [...targets.push, 'lefthook.yaml'] : targets.push;
      writeSyncConfig(pair.product, { starter: pair.origin, pull, push });
      const roots = [pair.from, pair.to];
      const before = capture(...roots);
      const lines = successLines(runCli(pair.product, [direction]));
      const extra = direction === 'pull' ? 'AGENTS.md' : 'lefthook.yaml';
      const other = direction === 'pull' ? 'lefthook.yaml' : 'AGENTS.md';
      const expected = [...(direction === 'pull' ? PULL_PATHS : DEFAULT_PATHS), extra].toSorted();
      expectSection(lines, COPY, COPY_NOTE, expected);
      expect(lines).not.toContain(indented(other));
      expectUnchanged(roots, before);
    },
  );
  it('同期入口のないプロダクトの初回 pull → 予定を表示し、--run で入口を取り込める', () => {
    const pair = makePair('pull');
    writeFile(pair.origin, 'starter/sync/index.ts', 'new entry\n');
    writeFile(pair.origin, 'starter/keep.txt', 'keep\n');
    writeSyncConfig(pair.product, { starter: pair.origin, pull: ['starter'], push: ['starter'] });
    const beforeOrigin = snapshotTree(pair.origin);
    const configBefore = readFileSync(join(pair.product, 'starter/config/sync.json'), 'utf8');
    const planned = successLines(runCli(pair.product, ['pull']));
    expect(planned).toContain(pullLine(pair.origin, pair.product));
    expect(planned).toContain(indented('starter/sync/index.ts'));
    expect(planned).toContain(indented('starter/keep.txt'));
    expect(planned).toContain(DRY_RUN_LINE);
    expect(existsSync(join(pair.product, 'starter/sync/index.ts'))).toBe(false);
    expect(successLines(runCli(pair.product, ['pull', '--run']))).toContain(
      `${countLine(COPIED, 2)} ${COPIED_NOTE}`,
    );
    expect(readFileSync(join(pair.product, 'starter/sync/index.ts'), 'utf8')).toBe('new entry\n');
    expect(readFileSync(join(pair.product, 'starter/keep.txt'), 'utf8')).toBe('keep\n');
    expect(readFileSync(join(pair.product, 'starter/config/sync.json'), 'utf8')).toBe(configBefore);
    expect(snapshotTree(pair.origin)).toEqual(beforeOrigin);
  });
  it.each(DIRECTIONS)('%s で package が同内容 → install を案内しない', (direction) => {
    const pair = makePair(direction);
    configure(pair, ['tooling', '.pi/package.json']);
    writeFile(pair.from, 'tooling/a.ts', 'a\n');
    writeFile(pair.from, '.pi/package.json', '{"same":true}\n');
    writeFile(pair.to, '.pi/package.json', '{"same":true}\n');
    expect(successLines(runCli(pair.product, [direction])).join('\n')).not.toContain(
      'pnpm install',
    );
    const result = runCli(pair.product, [direction, '--run']);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain(indented('tooling/a.ts'));
    expect(result.stdout).not.toContain('pnpm install');
  });
});
describe('同期の実行と比較', () => {
  it.each(DIRECTIONS)(
    '既定の %s --run → 未存在・バイト差だけをコピーし、同内容と相手だけのファイルを変えない',
    (direction) => {
      const pair = makePair(direction);
      const targets = defaultTargets();
      writeDefaultSource(pair.from);
      const sourceFiles: readonly (readonly [string, string])[] = [
        ['.pi/extensions/new.ts', 'new\n'],
        ['.pi/extensions/same.ts', 'same\n'],
        ['.pi/extensions/different.ts', 'new diff\n'],
        ['.pi/package.json', '{"name":"new"}\n'],
        ['.pi/test-support/shared.fixture.ts', 'shared\n'],
        ['tooling/test-support/helper.fixture.ts', 'helper\n'],
      ];
      for (const [rel, content] of sourceFiles) {
        writeFile(pair.from, rel, content);
      }
      writeFile(pair.to, '.pi/extensions/same.ts', 'same\n');
      writeFile(pair.to, '.pi/extensions/different.ts', 'old diff\n');
      writeFile(pair.to, 'tooling/only-dest.ts', 'only dest\n');
      writeSyncConfig(pair.product, {
        starter: pair.origin,
        pull: targets.pull,
        push: targets.push,
      });
      const expected = [
        ...(direction === 'pull' ? PULL_PATHS : DEFAULT_PATHS),
        '.pi/extensions/different.ts',
        '.pi/extensions/new.ts',
        'tooling/test-support/helper.fixture.ts',
      ].toSorted();
      const lines = successLines(runCli(pair.product, [direction, '--run']));
      expectSection(lines, COPY, COPY_NOTE, expected);
      expectSection(lines, COPIED, COPIED_NOTE, expected);
      expect(lines).not.toContain(indented('.pi/extensions/same.ts'));
      expect(lines).not.toContain(indented('tooling/only-dest.ts'));
      expect(lines).toContain(installLine('.pi', pair.to));
      for (const [rel, content] of sourceFiles) {
        expect(readFileSync(join(pair.to, rel), 'utf8')).toBe(content);
      }
      expect(readFileSync(join(pair.to, 'tooling/only-dest.ts'), 'utf8')).toBe('only dest\n');
      const beforeRerun = snapshotTree(pair.to);
      const rerun = runCli(pair.product, [direction, '--run']);
      expect(successLines(rerun)).toContain('copy: none');
      expect(rerun.stdout).not.toContain('pnpm install');
      expect(snapshotTree(pair.to)).toEqual(beforeRerun);
    },
  );
  it.each(DIRECTIONS)(
    '%s で正規化・重複・更新日時 → 辞書順に一度だけ処理し、同じ日時のバイト差だけをコピーする',
    (direction) => {
      const pair = makePair(direction);
      configure(pair, [
        'tooling/c.ts',
        './tooling/',
        'tooling',
        'tooling/a.ts',
        'tooling////',
        'notes/C:/file.txt',
      ]);
      writeFile(pair.from, 'notes/C:/file.txt', 'drive\n');
      writeFile(pair.to, 'notes/C:/file.txt', 'drive\n');
      writeFile(pair.from, 'tooling/a.ts', 'same\n');
      writeFile(pair.from, 'tooling/b.ts', 'b new\n');
      writeFile(pair.from, 'tooling/c.ts', 'c\n');
      writeFile(pair.to, 'tooling/a.ts', 'same\n');
      writeFile(pair.to, 'tooling/b.ts', 'b old\n');
      const sameTime = new Date('2026-01-01T00:00:00Z');
      const otherTime = new Date('2026-01-02T00:00:00Z');
      utimesSync(join(pair.from, 'tooling/b.ts'), sameTime, sameTime);
      utimesSync(join(pair.to, 'tooling/b.ts'), sameTime, sameTime);
      utimesSync(join(pair.from, 'tooling/a.ts'), sameTime, sameTime);
      utimesSync(join(pair.to, 'tooling/a.ts'), otherTime, otherTime);
      const lines = successLines(runCli(pair.product, [direction, '--run']));
      expect(lines).not.toContain(DRY_RUN_LINE);
      expectSection(lines, COPY, COPY_NOTE, ['tooling/b.ts', 'tooling/c.ts']);
      const copiedAt = lines.indexOf(`${countLine(COPIED, 2)} ${COPIED_NOTE}`);
      expect(copiedAt).toBeGreaterThanOrEqual(0);
      expect(lines.slice(copiedAt + 1, copiedAt + 3)).toEqual([
        indented('tooling/b.ts'),
        indented('tooling/c.ts'),
      ]);
      expect(readFileSync(join(pair.to, 'tooling/a.ts'), 'utf8')).toBe('same\n');
      expect(readFileSync(join(pair.to, 'tooling/b.ts'), 'utf8')).toBe('b new\n');
    },
  );
  const EMPTY_CASES = [
    ['空の指定', []],
    ['空のディレクトリ', ['tooling/empty']],
    ['一致した全件が保護対象', ['wrap']],
    ['保護領域配下の glob', ['issue/records/*']],
  ] as const;
  const EMPTY_ROWS = DIRECTIONS.flatMap((direction) =>
    EMPTY_CASES.map(([name, patterns]) => [direction, name, patterns] as const),
  );
  it.each(EMPTY_ROWS)('%s で%s → コピー不要で正常終了する', (direction, _name, patterns) => {
    const pair = makePair(direction);
    configure(pair, patterns);
    mkdirSync(join(pair.from, 'tooling', 'empty'), { recursive: true });
    writeFile(pair.from, 'wrap/node_modules/pkg/index.js', 'x\n');
    writeFile(pair.from, 'issue/records/a.md', 'record\n');
    const roots = [pair.from, pair.to];
    const before = capture(...roots);
    const dryLines = successLines(runCli(pair.product, [direction]));
    expect(dryLines).toContain('copy: none');
    expect(dryLines).not.toContain(DRY_RUN_LINE);
    const lines = successLines(runCli(pair.product, [direction, '--run']));
    expect(lines).toContain('missing: none');
    expect(lines).toContain('copy: none');
    expectUnchanged(roots, before);
  });
});
describe('同期の保護範囲', () => {
  it.each(DIRECTIONS)(
    '%s で一括・直接指定が混在 → 設定ディレクトリは直接指定だけを通し、保護対象とリンクを扱わず .starter を復活させない',
    (direction) => {
      const pair = makePair(direction);
      const direct = [
        '.pi/config/assistant.json',
        'tooling/config/ja-check.json',
        'starter/config/direct.json',
      ] as const;
      configure(pair, ['tooling', 'starter', 'issue', '.pi', '.pi/config/a*.json', ...direct]);
      const outside = fakeRoot();
      writeFile(outside, 'secret.txt', 'secret\n');
      const sourceFiles: readonly (readonly [string, string])[] = [
        ['.pi/config/assistant.json', '{"a":1}\n'],
        ['.pi/config/preset.json', 'source preset\n'],
        ['.pi/config/a*.json', 'wildcard\n'],
        ['.pi/extensions/e.ts', 'ext\n'],
        ['tooling/config/ja-check.json', '{"ja":1}\n'],
        ['tooling/config/other.json', 'source other\n'],
        ['tooling/normal.ts', 'tool\n'],
        ['starter/config/direct.json', '{"direct":1}\n'],
        ['starter/config/other.json', 'source starter other\n'],
        ['starter/keep.ts', 'keep\n'],
        ['issue/management/m.ts', 'mgmt\n'],
      ];
      const contents = new Map(sourceFiles);
      for (const [rel, content] of sourceFiles) {
        writeFile(pair.from, rel, content);
      }
      writeFile(pair.from, 'starter/product-ready/.starter', 'marker\n');
      writeFile(pair.from, 'issue/records/a.md', 'record a\n');
      writeFile(pair.from, 'tooling/node_modules/pkg/index.js', 'nm\n');
      writeFile(pair.from, 'tooling/.git/config', 'git\n');
      symlinkSync(join(outside, 'secret.txt'), join(pair.from, 'tooling', 'link.ts'));
      writeFile(pair.to, '.pi/config/preset.json', 'product preset\n');
      writeFile(pair.to, 'tooling/config/other.json', 'product other\n');
      writeFile(pair.to, 'starter/config/other.json', 'product starter other\n');
      writeFile(pair.to, 'issue/records/product.md', 'product record\n');
      const configBefore = readFileSync(join(pair.product, 'starter/config/sync.json'), 'utf8');
      const outsideBefore = snapshotTree(outside);
      const lines = successLines(runCli(pair.product, [direction, '--run']));
      const expected = [
        '.pi/config/assistant.json',
        '.pi/extensions/e.ts',
        'issue/management/m.ts',
        'starter/config/direct.json',
        'starter/keep.ts',
        'tooling/config/ja-check.json',
        'tooling/normal.ts',
      ].toSorted();
      expectSection(lines, COPY, COPY_NOTE, expected);
      expectSection(lines, COPIED, COPIED_NOTE, expected);
      for (const rel of expected) {
        expect(readFileSync(join(pair.to, rel), 'utf8')).toBe(contents.get(rel));
      }
      for (const rel of [
        '.pi/config/preset.json',
        '.pi/config/a*.json',
        'tooling/config/other.json',
        'starter/config/other.json',
        'starter/product-ready/.starter',
        'issue/records/a.md',
        'tooling/node_modules/pkg/index.js',
        'tooling/.git/config',
        'tooling/link.ts',
      ]) {
        expect(lines).not.toContain(indented(rel));
      }
      expect(readFileSync(join(pair.to, '.pi/config/preset.json'), 'utf8')).toBe(
        'product preset\n',
      );
      expect(readFileSync(join(pair.to, 'tooling/config/other.json'), 'utf8')).toBe(
        'product other\n',
      );
      expect(readFileSync(join(pair.to, 'starter/config/other.json'), 'utf8')).toBe(
        'product starter other\n',
      );
      expect(readFileSync(join(pair.to, 'issue/records/product.md'), 'utf8')).toBe(
        'product record\n',
      );
      expect(existsSync(join(pair.to, 'starter/product-ready/.starter'))).toBe(false);
      expect(existsSync(join(pair.to, 'issue/records/a.md'))).toBe(false);
      expect(existsSync(join(pair.to, 'tooling/node_modules'))).toBe(false);
      expect(existsSync(join(pair.to, 'tooling/.git'))).toBe(false);
      expect(existsSync(join(pair.to, 'tooling/link.ts'))).toBe(false);
      expect(readFileSync(join(pair.product, 'starter/config/sync.json'), 'utf8')).toBe(
        configBefore,
      );
      expect(snapshotTree(outside)).toEqual(outsideBefore);
    },
  );
  it.each(DIRECTIONS)(
    '%s で glob → 一致した通常ファイルだけをコピーし、リンクと保護領域をたどらない',
    (direction) => {
      if (!canCheckPermissions()) return;
      const pair = makePair(direction);
      const outside = fakeRoot();
      writeFile(outside, 'secret.ts', 'secret\n');
      writeFile(pair.from, 'wrap/a.ts', 'a\n');
      writeFile(pair.from, 'wrap/node_modules/pkg/index.ts', 'nm\n');
      writeFile(pair.from, 'wrap/.git/config.ts', 'git\n');
      symlinkSync(outside, join(pair.from, 'wrap', 'linked'), 'dir');
      configure(pair, ['wrap/**/*.ts']);
      chmodSync(join(pair.from, 'wrap/node_modules'), 0o000);
      chmodSync(join(pair.from, 'wrap/.git'), 0o000);
      let result: RunOut;
      try {
        result = runCli(pair.product, [direction, '--run']);
      } finally {
        chmodSync(join(pair.from, 'wrap/node_modules'), 0o755);
        chmodSync(join(pair.from, 'wrap/.git'), 0o755);
      }
      const lines = successLines(result);
      expectSection(lines, COPY, COPY_NOTE, ['wrap/a.ts']);
      expectSection(lines, COPIED, COPIED_NOTE, ['wrap/a.ts']);
      expect(readFileSync(join(pair.to, 'wrap/a.ts'), 'utf8')).toBe('a\n');
      expect(existsSync(join(pair.to, 'wrap/node_modules'))).toBe(false);
      expect(existsSync(join(pair.to, 'wrap/.git'))).toBe(false);
      expect(existsSync(join(pair.to, 'wrap/linked'))).toBe(false);
      expect(readFileSync(join(outside, 'secret.ts'), 'utf8')).toBe('secret\n');
    },
  );
});
const CLI_INVALID_CASES: readonly (readonly [string, readonly string[], RegExp])[] = [
  ['方向がない', [], /missing direction/],
  ['未知のオプション', ['--bad', 'pull'], /unknown argument: --bad/],
  ['余分な位置引数', ['pull', 'extra'], /unknown argument: extra/],
  ['未知の方向', ['sync'], /unknown direction: sync/],
];
const DIRECTORY_CONFIG = Symbol('directory');
type ConfigCase = readonly [string, string | null | typeof DIRECTORY_CONFIG, RegExp];
const INVALID_CONFIG_CASES: readonly ConfigCase[] = [
  ['設定ファイルがない', null, /no such file/],
  ['設定ファイルを読み取れない', DIRECTORY_CONFIG, /cannot be read/],
  ['JSON の構文が壊れている', '{', /invalid JSON/],
  ['最上位が配列', '[]', /must be an object/],
  ['最上位が null', 'null', /must be an object/],
  ['最上位が文字列', '"text"', /must be an object/],
  ['starter がない', '{"pull":[],"push":[]}', /missing starter/],
  ['pull がない', '{"starter":"s","push":[]}', /missing pull/],
  ['push がない', '{"starter":"s","pull":[]}', /missing push/],
  ['starter が文字列でない', '{"starter":42,"pull":[],"push":[]}', /non-empty string/],
  ['starter が空', '{"starter":"   ","pull":[],"push":[]}', /non-empty string/],
  ['starter が空文字', '{"starter":"","pull":[],"push":[]}', /non-empty string/],
  ['未知のキーがある', '{"copy":[],"extra":[]}', /unknown keys.*copy, extra/],
  ['pull が配列でない', '{"starter":"s","pull":"x","push":[]}', /pull list must be/],
  ['push が配列でない', '{"starter":"s","pull":[],"push":"x"}', /push list must be/],
  ['対象が文字列でない', '{"starter":"s","pull":[42],"push":[]}', /expected a string/],
  ['対象が空文字', '{"starter":"s","pull":[""],"push":[]}', /empty path/],
  ['対象が空白だけ', '{"starter":"s","pull":["   "],"push":[]}', /empty path/],
];
const INVALID_TARGET_CASES: readonly (readonly [string, string, RegExp])[] = [
  ['保護対象の直接指定', 'starter/config/sync.json', /protected/],
  ['正規化後に保護対象', './starter/product-ready/.starter', /protected/],
  ['保護対象の記録領域', 'issue/records', /issue\/records is protected/],
  ['保護対象の記録領域の配下', 'issue/records/a.md', /issue\/records is protected/],
  ['保護対象の node_modules', 'tooling/node_modules/pkg', /node_modules is protected/],
  ['保護対象の .git', '.git', /\.git is protected/],
  ['保護対象の設定の配下', 'starter/config/sync.json/child', /sync\.json is protected/],
  [
    '保護対象の許可ファイルの配下',
    'starter/product-ready/.starter/child',
    /\.starter is protected/,
  ],
  ['親参照', '../outside', /parent directory segments/],
  ['親参照を含む指定', 'tooling/../issue/records', /parent directory segments/],
  ['絶対パス', '/tmp/outside', /relative to the project root/],
  ['Windows の絶対パス', 'C:/work/a', /relative to the project root/],
  ['UNC パス', String.raw`\\server\share`, /relative to the project root/],
  ['ホーム基準', '~/starter', /relative to the project root/],
  ['ルート全体', '.', /project root cannot be synced/],
  ['ルートの ./', './', /project root cannot be synced/],
  ['先頭 glob', '*.md', /glob must start with a concrete directory/],
  ['先頭 glob が全階層', '**/*.ts', /glob must start with a concrete directory/],
];
const INVALID_TARGET_ROWS = DIRECTIONS.flatMap((direction) =>
  INVALID_TARGET_CASES.map(
    ([name, target, pattern]) => [direction, name, target, pattern] as const,
  ),
);
describe('同期の入力検証', () => {
  it.each(CLI_INVALID_CASES)(
    'CLI 引数に %s がある → 理由を示して変更せず拒否する',
    (_name, args, pattern) => {
      const pair = makePair('pull');
      writeSyncConfig(pair.product, { starter: pair.origin, pull: ['tooling'], push: ['tooling'] });
      writeFile(pair.origin, 'tooling/a.ts', 'new\n');
      expectRejected(pair.product, args, pattern, [pair.product, pair.origin]);
    },
  );
  it.each(INVALID_CONFIG_CASES)(
    '同期設定が%s → 設定先と理由を示して拒否する',
    (_name, content, pattern) => {
      const pair = makePair('pull');
      writeFile(pair.origin, 'tooling/a.ts', 'new\n');
      if (content === DIRECTORY_CONFIG) {
        mkdirSync(join(pair.product, 'starter', 'config', 'sync.json'), { recursive: true });
      } else if (content !== null) {
        writeFile(pair.product, 'starter/config/sync.json', content);
      }
      const result = expectRejected(pair.product, ['pull', '--run'], pattern, [
        pair.product,
        pair.origin,
      ]);
      expect(result.stderr).toContain(join(pair.product, 'starter', 'config', 'sync.json'));
    },
  );
  it.each(INVALID_TARGET_ROWS)(
    '%s で %s の対象 %s → コピー前に設定先と理由を示して拒否する',
    (direction, _name, target, pattern) => {
      const pair = makePair(direction);
      configure(pair, [target]);
      writeFile(pair.from, 'tooling/a.ts', 'new\n');
      const result = expectRejected(pair.product, [direction, '--run'], pattern, [
        pair.product,
        pair.origin,
      ]);
      expect(result.stderr).toContain(join(pair.product, 'starter', 'config', 'sync.json'));
    },
  );
  it.each(DIRECTIONS)(
    '%s を実行し、実行しない方向に禁止対象 → コピー前に拒否し実行方向も適用しない',
    (direction) => {
      const pair = makePair(direction);
      writeSyncConfig(pair.product, {
        starter: pair.origin,
        pull: direction === 'pull' ? ['tooling'] : ['.git'],
        push: direction === 'push' ? ['tooling'] : ['.git'],
      });
      writeFile(pair.from, 'tooling/a.ts', 'new\n');
      writeFile(pair.to, 'tooling/a.ts', 'old\n');
      const result = expectRejected(pair.product, [direction, '--run'], /is protected/, [
        pair.product,
        pair.origin,
      ]);
      expect(result.stderr).toContain(join(pair.product, 'starter', 'config', 'sync.json'));
    },
  );
});
type RootFailureCase = readonly [
  name: string,
  prepare: (product: string, origin: string) => string,
  pattern: RegExp,
];
const ROOT_FAILURE_CASES: readonly RootFailureCase[] = [
  ['同期相手が存在しない', (_product, origin) => join(origin, 'missing'), /no such directory/],
  [
    '同期相手が通常ファイル',
    (product) => {
      writeFile(product, 'starter-file.txt', 'file\n');
      return join(product, 'starter-file.txt');
    },
    /not a directory/,
  ],
  [
    '同期元と同期先が入れ子',
    (product) => {
      const nested = join(product, 'nested', 'deep');
      mkdirSync(nested, { recursive: true });
      return nested;
    },
    /overlap/,
  ],
  ['同期元が同期先の親', (product) => join(product, '..'), /overlap/],
];
const ROOT_FAILURE_ROWS = DIRECTIONS.flatMap((direction) =>
  ROOT_FAILURE_CASES.map(
    ([name, prepare, pattern]) => [direction, name, prepare, pattern] as const,
  ),
);
describe('同期元と同期先の関係', () => {
  it.each(DIRECTIONS)(
    '%s で同じ実体とリンク経由の同一実体・入れ子 → self と overlap として扱う',
    (direction) => {
      const root = fakeRoot();
      writeSyncConfig(root, { starter: root, pull: [], push: [] });
      const before = snapshotTree(root);
      expect(successLines(runCli(root, [direction, '--run']))).toEqual([sameLine(root)]);
      expect(snapshotTree(root)).toEqual(before);
      const base = fakeRoot();
      const linkedRoot = join(base, 'root');
      const link = join(base, 'link');
      mkdirSync(linkedRoot);
      symlinkSync(linkedRoot, link, 'dir');
      mkdirSync(join(linkedRoot, 'nested'));
      writeSyncConfig(linkedRoot, { starter: link, pull: [], push: [] });
      expect(successLines(runCli(linkedRoot, [direction, '--run']))).toEqual([
        sameLine(linkedRoot),
      ]);
      writeSyncConfig(linkedRoot, { starter: join(link, 'nested'), pull: [], push: [] });
      const result = runCli(linkedRoot, [direction, '--run']);
      expect(result.status).toBe(1);
      expect(result.stderr).toMatch(/overlap/);
      writeSyncConfig(join(linkedRoot, 'nested'), { starter: link, pull: [], push: [] });
      const reverse = runCli(join(linkedRoot, 'nested'), [direction, '--run']);
      expect(reverse.status).toBe(1);
      expect(reverse.stderr).toMatch(/overlap/);
    },
  );
  it.each(DIRECTIONS)('%s で似た名前の別ルート → 同一とみなさず同期する', (direction) => {
    const base = fakeRoot();
    const product = join(base, 'work');
    const origin = join(base, 'work-other');
    mkdirSync(product);
    mkdirSync(origin);
    writeSyncConfig(product, {
      starter: origin,
      pull: direction === 'pull' ? ['tooling'] : [],
      push: direction === 'push' ? ['tooling'] : [],
    });
    const from = direction === 'pull' ? origin : product;
    const to = direction === 'pull' ? product : origin;
    writeFile(from, 'tooling/a.ts', 'new\n');
    const lines = successLines(runCli(product, [direction, '--run']));
    expect(lines[0]).toBe(
      direction === 'pull' ? pullLine(origin, product) : pushLine(product, origin),
    );
    expect(readFileSync(join(to, 'tooling/a.ts'), 'utf8')).toBe('new\n');
  });
  it.each(ROOT_FAILURE_ROWS)(
    '%s で%s → コピー開始前に理由付きで失敗し、ツリーを変えない',
    (direction, _name, prepare, pattern) => {
      const pair = makePair(direction);
      writeSyncConfig(pair.product, {
        starter: prepare(pair.product, pair.origin),
        pull: ['tooling'],
        push: ['tooling'],
      });
      writeFile(pair.from, 'tooling/a.ts', 'new\n');
      expectRejected(pair.product, [direction, '--run'], pattern, [pair.product, pair.origin]);
    },
  );
  it.each(DIRECTIONS)('%s でコピー先の途中にリンク → コピーせず外部も変えない', (direction) => {
    const pair = makePair(direction);
    const external = fakeRoot();
    writeFile(external, 'keep.txt', 'keep\n');
    mkdirSync(join(pair.to, 'tooling'), { recursive: true });
    symlinkSync(external, join(pair.to, 'tooling', 'dir'), 'dir');
    writeFile(pair.from, 'tooling/dir/file.txt', 'new\n');
    writeFile(pair.from, 'tooling/other.txt', 'other\n');
    configure(pair, ['tooling']);
    expectRejected(pair.product, [direction, '--run'], /symbolic link/, [pair.to, external]);
  });
  it.each(DIRECTIONS)('%s でコピー先の末尾にリンク → コピーせずリンク先も変えない', (direction) => {
    const pair = makePair(direction);
    mkdirSync(join(pair.to, 'tooling'), { recursive: true });
    writeFile(pair.to, 'tooling/target.txt', 'target\n');
    symlinkSync(join(pair.to, 'tooling', 'target.txt'), join(pair.to, 'tooling', 'file.txt'));
    writeFile(pair.from, 'tooling/file.txt', 'new\n');
    writeFile(pair.from, 'tooling/other.txt', 'other\n');
    configure(pair, ['tooling']);
    expectRejected(pair.product, [direction, '--run'], /symbolic link/, [pair.to]);
  });
  it.each(DIRECTIONS)('%s でコピー先に同名のディレクトリ → 種別衝突で失敗する', (direction) => {
    const pair = makePair(direction);
    mkdirSync(join(pair.to, 'tooling', 'conflict'), { recursive: true });
    writeFile(pair.from, 'tooling/conflict', 'file\n');
    writeFile(pair.from, 'tooling/other.txt', 'other\n');
    configure(pair, ['tooling']);
    expectRejected(pair.product, [direction, '--run'], /conflicts with a directory/, [pair.to]);
  });
  it.each(DIRECTIONS)('%s でコピー先の親が通常ファイル → 種別衝突で失敗する', (direction) => {
    const pair = makePair(direction);
    writeFile(pair.to, 'tooling', 'block\n');
    writeFile(pair.from, 'tooling/child.txt', 'child\n');
    writeFile(pair.from, 'other/x.txt', 'other\n');
    configure(pair, ['tooling', 'other']);
    expectRejected(pair.product, [direction, '--run'], /conflicts with a file/, [pair.to]);
  });
  it.each(DIRECTIONS)('%s で同期相手を確認できない → 存在しない扱いにせず失敗する', (direction) => {
    if (!canCheckPermissions()) return;
    const pair = makePair(direction);
    const locked = join(pair.origin, 'locked');
    mkdirSync(join(locked, 'starter'), { recursive: true });
    writeSyncConfig(pair.product, { starter: join(locked, 'starter'), pull: [], push: [] });
    chmodSync(locked, 0o000);
    let result: RunOut;
    try {
      result = runCli(pair.product, [direction, '--run']);
    } finally {
      chmodSync(locked, 0o755);
    }
    expect(result.status).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toMatch(/EACCES|permission denied/);
  });
});
const SOURCE_LINK_TARGETS = ['linkdir', 'linkdir/secret.txt'] as const;
const SOURCE_LINK_ROWS = DIRECTIONS.flatMap((direction) =>
  SOURCE_LINK_TARGETS.map((target) => [direction, target] as const),
);
const READ_FAILURE_SIDES = ['source', 'dest'] as const;
const READ_FAILURE_ROWS = DIRECTIONS.flatMap((direction) =>
  READ_FAILURE_SIDES.map((side) => [direction, side] as const),
);
describe('同期元のリンクと比較の失敗', () => {
  it.each(SOURCE_LINK_ROWS)(
    '%s で同期元の直接指定が %s → リンクまたはリンク配下として拒否する',
    (direction, target) => {
      const pair = makePair(direction);
      const outside = fakeRoot();
      writeFile(outside, 'secret.txt', 'secret\n');
      symlinkSync(outside, join(pair.from, 'linkdir'), 'dir');
      writeFile(pair.from, 'tooling/a.ts', 'new\n');
      configure(pair, ['tooling', target]);
      expectRejected(pair.product, [direction, '--run'], /symbolic link/, [
        pair.from,
        pair.to,
        outside,
      ]);
    },
  );
  it.each(READ_FAILURE_ROWS)(
    '%s で比較対象の %s を読めない → コピー開始前に失敗し他の差分もコピーしない',
    (direction, side) => {
      if (!canCheckPermissions()) {
        return;
      }
      const pair = makePair(direction);
      configure(pair, ['tooling']);
      writeFile(pair.from, 'tooling/a.ts', 'new\n');
      writeFile(pair.from, 'tooling/b.ts', 'new b\n');
      writeFile(pair.to, 'tooling/a.ts', 'old\n');
      const locked =
        side === 'source' ? join(pair.from, 'tooling', 'a.ts') : join(pair.to, 'tooling', 'a.ts');
      chmodSync(locked, 0o000);
      let result: RunOut;
      try {
        result = runCli(pair.product, [direction, '--run']);
      } finally {
        chmodSync(locked, 0o644);
      }
      expect(result.status).toBe(1);
      expect(result.stdout).toBe('');
      expect(result.stderr).toMatch(/could not compare sync files/);
      expect(existsSync(join(pair.to, 'tooling/b.ts'))).toBe(false);
      expect(readFileSync(join(pair.to, 'tooling/a.ts'), 'utf8')).toBe('old\n');
    },
  );
  it.each(DIRECTIONS)(
    '%s で同期元のファイルを読めない → missing と区別して失敗する',
    (direction) => {
      if (!canCheckPermissions()) return;
      const pair = makePair(direction);
      configure(pair, ['locked/file.txt']);
      writeFile(pair.from, 'locked/file.txt', 'x\n');
      chmodSync(join(pair.from, 'locked'), 0o000);
      let result: RunOut;
      try {
        result = runCli(pair.product, [direction, '--run']);
      } finally {
        chmodSync(join(pair.from, 'locked'), 0o755);
      }
      expect(result.status).toBe(1);
      expect(result.stdout).toBe('');
      expect(result.stderr).toMatch(/cannot read source/);
    },
  );
});
describe('同期の失敗と再実行', () => {
  it.each(DIRECTIONS)(
    '%s でコピー元の一部が欠落し glob も無一致 → 1 件もコピーせず失敗する',
    (direction) => {
      const pair = makePair(direction);
      const missingTargets = [
        'tooling/z',
        'tooling/m',
        'tooling/b',
        'tooling/a',
        'tooling/d',
        'tooling/c',
        'tooling/h',
        'tooling/*.nomatch',
      ] as const;
      configure(pair, ['.pi/package.json', 'tooling/a.ts', ...missingTargets]);
      writeFile(pair.from, '.pi/package.json', '{"name":"x"}\n');
      writeFile(pair.from, 'tooling/a.ts', 'new\n');
      const roots = [pair.from, pair.to];
      const before = capture(...roots);
      const lines = failureLines(runCli(pair.product, [direction, '--run']));
      const expectedMissing = missingTargets.toSorted();
      expectSection(lines, MISSING, MISSING_NOTE, expectedMissing);
      const missingAt = lines.indexOf(`${countLine(MISSING, 8)} ${MISSING_NOTE}`);
      expect(lines.slice(missingAt + 1, missingAt + 9)).toEqual(expectedMissing.map(indented));
      expectSection(lines, COPY, COPY_NOTE, ['.pi/package.json', 'tooling/a.ts']);
      expect(lines).toContain(NOT_COPIED_LINE);
      expect(lines.join('\n')).not.toContain('pnpm install');
      expectUnchanged(roots, before);
    },
  );
  it.each(DIRECTIONS)(
    '%s で package をコピーせず失敗 → 完了分と失敗を区別し、直すと残りだけを写す',
    (direction) => {
      if (!canCheckPermissions()) {
        return;
      }
      const pair = makePair(direction);
      configure(pair, ['tooling']);
      writeFile(pair.from, 'tooling/a.txt', 'A\n');
      writeFile(pair.from, 'tooling/dir/b.txt', 'B\n');
      mkdirSync(join(pair.to, 'tooling', 'dir'), { recursive: true });
      chmodSync(join(pair.to, 'tooling', 'dir'), 0o555);
      let first: RunOut;
      try {
        first = runCli(pair.product, [direction, '--run']);
      } finally {
        chmodSync(join(pair.to, 'tooling', 'dir'), 0o755);
      }
      const firstLines = failureLines(first);
      expectSection(firstLines, COPIED, COPIED_NOTE, ['tooling/a.txt']);
      expectFailedAt(firstLines, 'tooling/dir/b.txt');
      expect(first.stdout).not.toContain('pnpm install');
      expect(readFileSync(join(pair.to, 'tooling/a.txt'), 'utf8')).toBe('A\n');
      expect(existsSync(join(pair.to, 'tooling/dir/b.txt'))).toBe(false);
      const retryLines = successLines(runCli(pair.product, [direction, '--run']));
      expectSection(retryLines, COPY, COPY_NOTE, ['tooling/dir/b.txt']);
      expect(retryLines).not.toContain(indented('tooling/a.txt'));
      expect(readFileSync(join(pair.to, 'tooling/dir/b.txt'), 'utf8')).toBe('B\n');
    },
  );
  it('pull で対象不足のためコピー前に中止 → 変更せず失敗し、package が予定でも install を案内しない', () => {
    const pair = makePair('pull');
    writeFile(pair.origin, '.pi/package.json', '{"name":"x"}\n');
    writeFile(pair.origin, 'tooling/a.ts', 'new\n');
    writeSyncConfig(pair.product, {
      starter: pair.origin,
      pull: ['.pi/package.json', 'tooling/a.ts', 'tooling/missing.txt'],
      push: [],
    });
    const before = snapshotTree(pair.product);
    const lines = failureLines(runCli(pair.product, ['pull', '--run']));
    expectSection(lines, MISSING, MISSING_NOTE, ['tooling/missing.txt']);
    expectSection(lines, COPY, COPY_NOTE, ['.pi/package.json', 'tooling/a.ts']);
    expect(lines).toContain(NOT_COPIED_LINE);
    expect(lines.join('\n')).not.toContain('pnpm install');
    expect(snapshotTree(pair.product)).toEqual(before);
    expect(existsSync(join(pair.product, '.pi/package.json'))).toBe(false);
  });
});
describe('パッケージのコピーを含む失敗（Keep）', () => {
  it('pull で package のコピー後に別ファイルが失敗 → 完了分と失敗を示し、プロダクト側で install を案内する', () => {
    if (!canCheckPermissions()) {
      return;
    }
    const { pair, readonlyDir } = preparePackageFailure('pull');
    let result: RunOut;
    try {
      result = runCli(pair.product, ['pull', '--run']);
    } finally {
      chmodSync(readonlyDir, 0o755);
    }
    const lines = failureLines(result);
    expectSection(lines, COPIED, COPIED_NOTE, ['.pi/package.json', 'tooling/a.txt']);
    expectFailedAt(lines, 'tooling/dir/b.txt');
    expect(lines).toContain(installLine('.pi', pair.to));
    expect(readFileSync(join(pair.to, '.pi/package.json'), 'utf8')).toBe('{"name":"x"}\n');
  });
  it('pull で package のコピー後に失敗し原因未解消のまま再実行 → 再実行でも install を案内し、残りの差分だけを対象にする', () => {
    if (!canCheckPermissions()) {
      return;
    }
    const { pair, readonlyDir } = preparePackageFailure('pull');
    let retry: RunOut;
    try {
      expect(runCli(pair.product, ['pull', '--run']).status).toBe(1);
      retry = runCli(pair.product, ['pull', '--run']);
    } finally {
      chmodSync(readonlyDir, 0o755);
    }
    const lines = failureLines(retry);
    expectSection(lines, COPY, COPY_NOTE, ['tooling/dir/b.txt']);
    expectFailedAt(lines, 'tooling/dir/b.txt');
    expect(lines).toContain(installLine('.pi', pair.to));
  });
  it('push で package のコピー後に別ファイルが失敗 → 完了分と失敗を示し、スターター側で install を案内する', () => {
    if (!canCheckPermissions()) {
      return;
    }
    const { pair, readonlyDir } = preparePackageFailure('push');
    let result: RunOut;
    try {
      result = runCli(pair.product, ['push', '--run']);
    } finally {
      chmodSync(readonlyDir, 0o755);
    }
    const lines = failureLines(result);
    expectSection(lines, COPIED, COPIED_NOTE, ['.pi/package.json', 'tooling/a.txt']);
    expectFailedAt(lines, 'tooling/dir/b.txt');
    expect(lines).toContain(installLine('.pi', pair.to));
    expect(readFileSync(join(pair.to, '.pi/package.json'), 'utf8')).toBe('{"name":"x"}\n');
  });
  it('push で package 自体のコピーが失敗 → 失敗を示し、同期先への install を案内しない', () => {
    if (!canCheckPermissions()) {
      return;
    }
    const pair = makePair('push');
    writeFile(pair.from, '.pi/package.json', '{"name":"x"}\n');
    const readonlyDir = join(pair.to, '.pi');
    mkdirSync(readonlyDir, { recursive: true });
    chmodSync(readonlyDir, 0o555);
    writeSyncConfig(pair.product, {
      starter: pair.origin,
      pull: [],
      push: ['.pi/package.json'],
    });
    let result: RunOut;
    try {
      result = runCli(pair.product, ['push', '--run']);
    } finally {
      chmodSync(readonlyDir, 0o755);
    }
    const lines = failureLines(result);
    expect(lines).toContain('copied (0): none');
    expectFailedAt(lines, '.pi/package.json');
    expect(result.stdout).not.toContain('pnpm install');
    expect(existsSync(join(pair.to, '.pi/package.json'))).toBe(false);
  });
});
type TildeSpec = readonly [label: string, starter: string, resolveOrigin: (home: string) => string];
const TILDE_SPECS: readonly TildeSpec[] = [
  ['~', '~', (home) => home],
  ['~/starter-root', '~/starter-root', (home) => join(home, 'starter-root')],
];
const TILDE_ROWS = DIRECTIONS.flatMap((direction) =>
  TILDE_SPECS.map(
    ([label, starter, resolveOrigin]) => [direction, label, starter, resolveOrigin] as const,
  ),
);
describe('同期元の ~ の解決', () => {
  it.each(TILDE_ROWS)(
    '%s で starter に %s → home 基準で解決し、方向表示と差分コピーに使う',
    (direction, _label, starter, resolveOrigin) => {
      const home = fakeRoot();
      const origin = resolveOrigin(home);
      mkdirSync(origin, { recursive: true });
      const product = fakeRoot();
      writeSyncConfig(product, {
        starter,
        pull: direction === 'pull' ? ['tooling'] : [],
        push: direction === 'push' ? ['tooling'] : [],
      });
      const from = direction === 'pull' ? origin : product;
      const to = direction === 'pull' ? product : origin;
      writeFile(from, 'tooling/a.ts', 'new\n');
      const lines = successLines(runCli(product, [direction, '--run'], home));
      expect(lines[0]).toBe(
        direction === 'pull' ? pullLine(origin, product) : pushLine(product, origin),
      );
      expect(readFileSync(join(to, 'tooling/a.ts'), 'utf8')).toBe('new\n');
    },
  );
  it.each(TILDE_ROWS)(
    '%s で starter に %s を指定して実体が自分 → same と伝えて変更せず正常終了する',
    (direction, _label, starter, resolveOrigin) => {
      const home = fakeRoot();
      const product = resolveOrigin(home);
      mkdirSync(product, { recursive: true });
      writeSyncConfig(product, { starter, pull: [], push: [] });
      const before = snapshotTree(product);
      expect(successLines(runCli(product, [direction, '--run'], home))).toEqual([
        sameLine(product),
      ]);
      expect(snapshotTree(product)).toEqual(before);
    },
  );
});
