/**
 * `harness-sync` の入口 `index.mjs` を子プロセスとして実行し、通し（copy、missing、終了コード、3 種のエラー、same、install、`--run`）を試す。
 *
 * 細かい分岐は `collect`、`path`、`diff`、`display` の単体と `harness.config.test.ts` で見る。
 */

import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import config, { HARNESS_CONFIG_FILE, configPath } from '../../harness.config.ts';
import { fakeRoot, writeFile } from '../../tooling/test-support/file-tree.fixture.ts';
import {
  writeHarnessConfig,
  writeSyncConfig,
} from '../../tooling/test-support/harness-config.fixture.ts';
import {
  COPY,
  EXTENSION_CONFIG_FILES,
  MISSING,
  RUN_FLAG,
  countLine,
  indented,
  installLine,
  pullLine,
  pushLine,
  sameLine,
  writeExtensionConfigs,
} from './harness-sync.fixture.ts';

const SCRIPT = join(process.cwd(), 'scripts', 'harness-sync', 'index.mjs');

interface RunOut {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
}

function run(args: readonly string[], cwd?: string, env?: Record<string, string>): RunOut {
  const result = spawnSync('node', [SCRIPT, ...args], {
    encoding: 'utf8',
    cwd: cwd ?? process.cwd(),
    env: { ...process.env, ...env },
  });
  return { status: result.status ?? -1, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}

function writeSync(
  root: string,
  starter: string,
  copy: readonly string[] = ['.pi'],
  push: readonly string[] = ['.pi'],
): void {
  writeSyncConfig(root, { starter, copy, push });
}

/** 元と先の 2 つを作り、先に同期設定と相手のパスを置く */
function pair(
  copy: readonly string[] = ['.pi'],
  push: readonly string[] = ['.pi'],
): { readonly origin: string; readonly local: string } {
  const origin = fakeRoot();
  const local = fakeRoot();
  writeSync(local, origin, copy, push);
  return { origin, local };
}

function errorLines(out: RunOut): string[] {
  return out.stderr.trim().split('\n');
}

/** ツリー全体の写し（パスの相対 → 中身）。エラー時に何も書いていないことの照合に使う */
function snapTree(root: string): Readonly<Record<string, string>> {
  const out: Record<string, string> = {};
  const walk = (dir: string): void => {
    const entries = readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name === 'node_modules' || entry.name === '.git') {
        continue;
      }
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile()) {
        out[relative(root, full).split(sep).join('/')] = readFileSync(full, 'utf8');
      }
    }
  };
  walk(root);
  return out;
}

describe('harness main', () => {
  it('(happy) 中身違いの同じパス → copy に出て exit 0', () => {
    const { origin, local } = pair();
    const rel = '.pi/a.ts';
    writeFile(origin, rel, 'B\n');
    writeFile(local, rel, 'A\n');
    const out = run(['pull'], local);
    expect(out.status).toBe(0);
    expect(out.stderr).toBe('');
    expect(out.stdout).toContain(pullLine(origin, local));
    expect(out.stdout).toContain(countLine(COPY, [rel].length));
    expect(out.stdout).toContain(indented(rel));
    expect(out.stdout).toContain('missing: none');
  });

  it('(empty) 同じ中身の同じパス → copy に出ず exit 0', () => {
    const { origin, local } = pair();
    const rel = '.pi/a.ts';
    writeFile(origin, rel, 'same\n');
    writeFile(local, rel, 'same\n');
    const out = run(['pull'], local);
    expect(out.status).toBe(0);
    expect(out.stdout).toContain('copy: none');
  });

  it('(happy) 元に無いパス → missing に出て exit 1', () => {
    const rel = '.pi/a.ts';
    const { local } = pair([rel], [rel]);
    const out = run(['pull'], local);
    expect(out.status).toBe(1);
    expect(out.stdout).toContain(countLine(MISSING, [rel].length));
    expect(out.stdout).toContain(indented(rel));
    expect(out.stdout).toContain('copy: none');
  });

  it('(empty) 両側のパスが空 → 0 行で exit 0', () => {
    const { origin, local } = pair();
    mkdirSync(join(origin, '.pi'), { recursive: true });
    mkdirSync(join(local, '.pi'), { recursive: true });
    const out = run(['pull'], local);
    expect(out.status).toBe(0);
    expect(out.stdout).toContain('copy: none');
  });

  it('(happy) pull の一覧 → 向きの一覧だけを読む', () => {
    const { origin, local } = pair(['.pi/a.ts'], ['.pi/b.ts']);
    writeFile(origin, '.pi/a.ts', 'a\n');
    writeFile(origin, '.pi/b.ts', 'b\n');
    const pullOut = run(['pull'], local);
    expect(pullOut.status).toBe(0);
    expect(pullOut.stdout).toContain(indented('.pi/a.ts'));
    expect(pullOut.stdout).not.toContain(indented('.pi/b.ts'));
  });

  it('(happy) push の一覧 → 向きの一覧だけを読む', () => {
    const { local: pushLocal } = pair(['.pi/a.ts'], ['.pi/b.ts']);
    writeFile(pushLocal, '.pi/a.ts', 'a\n');
    writeFile(pushLocal, '.pi/b.ts', 'b\n');
    const pushOut = run(['push'], pushLocal);
    expect(pushOut.status).toBe(0);
    expect(pushOut.stdout).toContain(indented('.pi/b.ts'));
    expect(pushOut.stdout).not.toContain(indented('.pi/a.ts'));
  });
});

describe('harness errors', () => {
  it('(error) copy が配列でない → 1 行で exit 1', () => {
    const origin = fakeRoot();
    const local = fakeRoot();
    writeSyncConfig(local, { starter: origin, copy: 'x', push: [] });
    const out = run(['pull'], local);
    expect(out.status).toBe(1);
    expect(out.stdout).toBe('');
    expect(errorLines(out)).toHaveLength(1);
  });

  it('(error) starter の指すパスが無い → 1 行で exit 1', () => {
    const local = fakeRoot();
    writeSync(local, join(local, 'no-such-starter'));
    writeFile(local, '.pi/a.ts', 'A\n');
    const out = run(['pull'], local);
    expect(out.status).toBe(1);
    expect(out.stdout).toBe('');
    expect(errorLines(out)).toHaveLength(1);
  });

  it('(error) 向きが無い → 1 行で exit 1', () => {
    const { local } = pair();
    const out = run([], local);
    expect(out.status).toBe(1);
    expect(out.stdout).toBe('');
    expect(errorLines(out)).toHaveLength(1);
  });
});

describe('harness starter', () => {
  it('(happy) starter が自身を指す → same の 1 行が出る', () => {
    const local = fakeRoot();
    const origin = fakeRoot();
    writeSync(local, local);
    writeFile(local, '.pi/a.ts', 'A\n');
    writeFile(origin, '.pi/a.ts', 'B\n');
    const beforeLocal = snapTree(local);
    const beforeOrigin = snapTree(origin);
    const out = run(['pull'], local);
    expect(out.status).toBe(0);
    expect(out.stdout.trim().split('\n')).toHaveLength(1);
    expect(out.stdout).toContain(sameLine(local));
    expect(snapTree(local)).toEqual(beforeLocal);
    expect(snapTree(origin)).toEqual(beforeOrigin);
  });
});

/** 偽ツリーに同期対象のパターンごとのファイルを書く */
function seedPatterns(root: string, patterns: readonly string[], side: string): void {
  for (const pattern of patterns) {
    writeFile(root, aPathFor(pattern), `${side} ${pattern}\n`);
  }
}

const SHARED_HELPERS = [
  '.pi/extensions/assistant/child-process.fixture.ts',
  '.pi/test-support/settings.fixture.ts',
  'tooling/checks/test-support/checks.fixture.ts',
  'tooling/checks/test-support/tsc.fixture.ts',
  'tooling/test-support/file-tree.fixture.ts',
  'tooling/test-support/harness-config.fixture.ts',
  'tooling/test-support/temp-dir.fixture.ts',
  'scripts/harness-sync/harness-sync.fixture.ts',
] as const;

const PUSH_HELPERS = SHARED_HELPERS.filter(
  (rel) => rel !== '.pi/extensions/assistant/child-process.fixture.ts',
);

describe('harness setting pull', () => {
  it('(happy) 既定のpull対象がある → 対象の全パターンがプロダクト側へ取り込まれる', () => {
    const copy = config.sync.copy;
    const { origin, local } = pair(copy, config.sync.push);
    for (const pattern of copy) {
      writeFile(origin, aPathFor(pattern), `from ${pattern}\n`);
    }
    const out = run(['pull', RUN_FLAG], local);
    expect(out.status).toBe(0);
    for (const pattern of copy) {
      expect(readFileSync(join(local, aPathFor(pattern)), 'utf8')).toBe(`from ${pattern}\n`);
    }
  });

  it('(happy) 同期元に共通設定のファイルがある → pullでプロダクト側の共通設定は変わらない', () => {
    const copy = config.sync.copy;
    const { origin, local } = pair(copy, config.sync.push);
    for (const pattern of copy) {
      writeFile(origin, aPathFor(pattern), `from ${pattern}\n`);
    }
    const localConfig = readFileSync(configPath(local), 'utf8');
    writeHarnessConfig(origin, 'starter harness.config.ts\n');
    const out = run(['pull', RUN_FLAG], local);
    expect(out.status).toBe(0);
    expect(readFileSync(configPath(local), 'utf8')).toBe(localConfig);
  });

  it('(happy) 同期元に4つの拡張設定がある → assistant.jsonだけが更新されほかの3設定を保つ', () => {
    const copy = config.sync.copy;
    const { origin, local } = pair(copy, config.sync.push);
    for (const pattern of copy) {
      writeFile(origin, aPathFor(pattern), `from ${pattern}\n`);
    }
    writeExtensionConfigs(origin, 'starter');
    writeExtensionConfigs(local, 'product');
    const out = run(['pull', RUN_FLAG], local);
    expect(out.status).toBe(0);
    expect(readFileSync(join(local, '.pi/config/assistant.json'), 'utf8')).toBe(
      'starter .pi/config/assistant.json\n',
    );
    for (const rel of EXTENSION_CONFIG_FILES) {
      if (rel === '.pi/config/assistant.json') {
        continue;
      }
      expect(readFileSync(join(local, rel), 'utf8')).toBe(`product ${rel}\n`);
    }
    expect(out.stdout).not.toContain('.pi/config/context-precompact.json');
    expect(out.stdout).not.toContain('.pi/config/preset.json');
    expect(out.stdout).not.toContain('.pi/config/thinking-scrub.json');
  });

  it('(happy) 双方に異なる記録と管理・変異検査の実装がある → 実装の取り込み後もプロダクト側の記録は変わらない', () => {
    const copy = config.sync.copy;
    const { origin, local } = pair(copy, config.sync.push);
    for (const pattern of copy) {
      writeFile(origin, aPathFor(pattern), `from ${pattern}\n`);
    }
    writeFile(origin, 'tooling/git/index.ts', 'starter git implementation\n');
    writeFile(origin, 'tooling/checks/lint/index.ts', 'starter check implementation\n');
    writeFile(origin, 'tooling/vitest/index.ts', 'starter vitest implementation\n');
    writeFile(origin, 'tooling/mutator/index.ts', 'starter mutator implementation\n');
    writeFile(origin, 'tooling/config/ja-check.json', 'starter check config\n');
    writeFile(local, 'tooling/config/ja-check.json', 'product check config\n');
    const records = 'issue/records/10wip/261130_CIM_01.md';
    writeFile(origin, records, 'starter records\n');
    writeFile(local, records, 'product records\n');
    writeFile(origin, 'issue/management/index.ts', 'starter management implementation\n');
    writeFile(local, 'issue/management/index.ts', 'product management implementation\n');
    writeFile(origin, 'issue/mutation-check/index.ts', 'starter mutation-check implementation\n');
    writeFile(local, 'issue/mutation-check/index.ts', 'product mutation-check implementation\n');
    writeFile(origin, 'package.json', '{"name":"starter"}\n');
    writeFile(local, 'package.json', '{"name":"product","type":"module"}\n');
    const kept = ['pnpm-lock.yaml', 'mutator.config.ts'];
    for (const rel of kept) {
      writeFile(origin, rel, `starter ${rel}\n`);
      writeFile(local, rel, `product ${rel}\n`);
    }
    const localConfig = readFileSync(configPath(local), 'utf8');
    writeHarnessConfig(origin, 'starter harness.config.ts\n');
    const out = run(['pull', RUN_FLAG], local);
    expect(out.status).toBe(0);
    expect(readFileSync(join(local, 'tooling/git/index.ts'), 'utf8')).toBe(
      'starter git implementation\n',
    );
    expect(readFileSync(join(local, 'tooling/checks/lint/index.ts'), 'utf8')).toBe(
      'starter check implementation\n',
    );
    expect(readFileSync(join(local, 'tooling/vitest/index.ts'), 'utf8')).toBe(
      'starter vitest implementation\n',
    );
    expect(readFileSync(join(local, 'tooling/mutator/index.ts'), 'utf8')).toBe(
      'starter mutator implementation\n',
    );
    expect(readFileSync(join(local, 'issue/management/index.ts'), 'utf8')).toBe(
      'starter management implementation\n',
    );
    expect(readFileSync(join(local, 'issue/mutation-check/index.ts'), 'utf8')).toBe(
      'starter mutation-check implementation\n',
    );
    expect(readFileSync(join(local, records), 'utf8')).toBe('product records\n');
    expect(readFileSync(join(local, 'tooling/config/ja-check.json'), 'utf8')).toBe(
      'product check config\n',
    );
    expect(readFileSync(join(local, 'package.json'), 'utf8')).toBe(
      '{"name":"product","type":"module"}\n',
    );
    for (const rel of kept) {
      expect(readFileSync(join(local, rel), 'utf8')).toBe(`product ${rel}\n`);
    }
    expect(readFileSync(configPath(local), 'utf8')).toBe(localConfig);
  });

  it('(happy) 同期元に共有補助を使うテストと補助がある → pullで必要な共有fixtureが取り込まれ参照できる', () => {
    const copy = config.sync.copy;
    const { origin, local } = pair(copy, config.sync.push);
    for (const pattern of copy) {
      writeFile(origin, aPathFor(pattern), `from ${pattern}\n`);
    }
    for (const rel of SHARED_HELPERS) {
      writeFile(origin, rel, `from ${rel}\n`);
    }
    writeFile(
      origin,
      'scripts/harness-sync/index.test.ts',
      "import './harness-sync.fixture.ts';\n",
    );
    const out = run(['pull', RUN_FLAG], local);
    expect(out.status).toBe(0);
    for (const rel of SHARED_HELPERS) {
      expect(readFileSync(join(local, rel), 'utf8')).toBe(`from ${rel}\n`);
    }
    expect(readFileSync(join(local, 'scripts/harness-sync/index.test.ts'), 'utf8')).toBe(
      "import './harness-sync.fixture.ts';\n",
    );
  });

  it('(happy) 独自のassistant.jsonをpull対象から外している → 独自のassistant.jsonを保ち拡張の更新を取り込む', () => {
    const copy = config.sync.copy.filter((pattern) => pattern !== '.pi/config/assistant.json');
    const { origin, local } = pair(copy, config.sync.push);
    for (const pattern of copy) {
      writeFile(origin, aPathFor(pattern), `from ${pattern}\n`);
    }
    writeFile(origin, '.pi/config/assistant.json', 'starter assistant\n');
    writeFile(local, '.pi/config/assistant.json', 'product assistant\n');
    const out = run(['pull', RUN_FLAG], local);
    expect(out.status).toBe(0);
    expect(readFileSync(join(local, '.pi/config/assistant.json'), 'utf8')).toBe(
      'product assistant\n',
    );
    expect(readFileSync(join(local, '.pi/extensions/a.ts'), 'utf8')).toBe('from .pi/extensions\n');
    expect(out.stdout).not.toContain('.pi/config/assistant.json');
  });
});

describe('harness setting push', () => {
  it('(happy) 同期先に共有補助を使うテストがある → 必要な共有fixtureが書き戻される', () => {
    const { origin, local } = pair([], config.sync.push);
    seedPatterns(local, config.sync.push, 'product');
    for (const rel of PUSH_HELPERS) {
      writeFile(local, rel, `product ${rel}\n`);
      writeFile(origin, rel, `starter ${rel}\n`);
    }
    writeFile(local, 'scripts/harness-sync/index.test.ts', "import './harness-sync.fixture.ts';\n");
    writeFile(origin, 'scripts/harness-sync/index.test.ts', 'starter test\n');
    const out = run(['push', RUN_FLAG], local);
    expect(out.status).toBe(0);
    for (const rel of PUSH_HELPERS) {
      expect(readFileSync(join(origin, rel), 'utf8')).toBe(`product ${rel}\n`);
    }
    expect(readFileSync(join(origin, 'scripts/harness-sync/index.test.ts'), 'utf8')).toBe(
      "import './harness-sync.fixture.ts';\n",
    );
  });

  it('(happy) プロダクト側で4つの拡張設定を変更した → pushで4設定がスターターへ書き戻されない', () => {
    const { origin, local } = pair([], config.sync.push);
    seedPatterns(local, config.sync.push, 'product');
    writeExtensionConfigs(origin, 'starter');
    writeExtensionConfigs(local, 'product');
    const out = run(['push', RUN_FLAG], local);
    expect(out.status).toBe(0);
    for (const rel of EXTENSION_CONFIG_FILES) {
      expect(readFileSync(join(origin, rel), 'utf8')).toBe(`starter ${rel}\n`);
      expect(readFileSync(join(local, rel), 'utf8')).toBe(`product ${rel}\n`);
    }
    expect(out.stdout).not.toContain('.pi/config/');
  });

  it('(happy) プロダクト側で子プロセスのfixtureと無関係な拡張を変更した → 子プロセスfixtureだけが書き戻される', () => {
    const { origin, local } = pair([], config.sync.push);
    seedPatterns(local, config.sync.push, 'product');
    const childProcess = '.pi/extensions/assistant/child-process.fixture.ts';
    writeFile(local, childProcess, 'product child-process\n');
    writeFile(origin, childProcess, 'starter child-process\n');
    const unrelated = ['.pi/extensions/assistant/index.ts', '.pi/extensions/preset/index.ts'];
    for (const rel of unrelated) {
      writeFile(local, rel, `product ${rel}\n`);
      writeFile(origin, rel, `starter ${rel}\n`);
    }
    const out = run(['push', RUN_FLAG], local);
    expect(out.status).toBe(0);
    expect(readFileSync(join(origin, childProcess), 'utf8')).toBe('product child-process\n');
    for (const rel of unrelated) {
      expect(readFileSync(join(origin, rel), 'utf8')).toBe(`starter ${rel}\n`);
      expect(readFileSync(join(local, rel), 'utf8')).toBe(`product ${rel}\n`);
      expect(out.stdout).not.toContain(rel);
    }
  });

  it('(happy) 双方に異なる記録と管理・変異検査の実装がある → 実装の書き戻し後もスターター側の記録は変わらない', () => {
    const { origin, local } = pair([], config.sync.push);
    seedPatterns(local, config.sync.push, 'product');
    const changes = [
      'tooling/git/index.ts',
      'tooling/checks/lint/index.ts',
      'tooling/vitest/index.ts',
      'tooling/mutator/index.ts',
      'issue/management/index.ts',
      'issue/mutation-check/index.ts',
    ];
    for (const rel of changes) {
      writeFile(local, rel, `product ${rel}\n`);
      writeFile(origin, rel, `starter ${rel}\n`);
    }
    writeFile(local, 'tooling/config/suppression-check.json', 'product check config\n');
    writeFile(origin, 'tooling/config/suppression-check.json', 'starter check config\n');
    const records = 'issue/records/10wip/261130_CIM_01.md';
    writeFile(origin, records, 'starter records\n');
    writeFile(local, records, 'product records\n');
    const out = run(['push', RUN_FLAG], local);
    expect(out.status).toBe(0);
    for (const rel of changes) {
      expect(readFileSync(join(origin, rel), 'utf8')).toBe(`product ${rel}\n`);
    }
    expect(readFileSync(join(origin, records), 'utf8')).toBe('starter records\n');
    expect(readFileSync(join(local, records), 'utf8')).toBe('product records\n');
    expect(readFileSync(join(origin, 'tooling/config/suppression-check.json'), 'utf8')).toBe(
      'starter check config\n',
    );
  });

  it('(boundary) push の指定が共通設定と通常の同期対象に一致する → 通常の対象を同期してもスターター側の共通設定は変わらない', () => {
    const { origin, local } = pair(['.pi'], [HARNESS_CONFIG_FILE, '.pi']);
    writeFile(local, '.pi/a.ts', 'L\n');
    writeFile(origin, '.pi/a.ts', 'O\n');
    writeHarnessConfig(origin, 'starter config\n');
    const out = run(['push', RUN_FLAG], local);
    expect(out.status).toBe(0);
    expect(readFileSync(join(origin, '.pi', 'a.ts'), 'utf8')).toBe('L\n');
    expect(readFileSync(configPath(origin), 'utf8')).toBe('starter config\n');
  });
});
/** 一覧の 1 項目から、偽ツリーに置く 1 つのパスを作る */
function aPathFor(pattern: string): string {
  if (pattern.includes('*')) {
    return pattern.replaceAll('*', 'x');
  }
  return /\.[a-z]+$/.test(pattern) ? pattern : `${pattern}/a.ts`;
}

describe('harness apply (--run)', () => {
  it('(happy) pull --run → 写す', () => {
    const rels = ['.pi/a.ts', '.pi/extra.ts'];
    const { origin, local } = pair(rels, rels);
    writeFile(origin, '.pi/a.ts', 'B\n');
    writeFile(origin, '.pi/extra.ts', 'extra\n');
    writeFile(local, '.pi/a.ts', 'A\n');
    const out = run(['pull', RUN_FLAG], local);
    expect(out.status).toBe(0);
    expect(out.stdout).toContain(countLine(COPY, rels.length));
    expect(readFileSync(join(local, '.pi', 'a.ts'), 'utf8')).toBe('B\n');
    expect(readFileSync(join(local, '.pi', 'extra.ts'), 'utf8')).toBe('extra\n');
    expect(readFileSync(join(origin, '.pi', 'a.ts'), 'utf8')).toBe('B\n');
  });

  it('(happy) push --run → originに写して exit 0', () => {
    const { origin, local } = pair(['.pi/a.ts'], ['.pi/a.ts', '.pi/extra.ts']);
    writeFile(local, '.pi/a.ts', 'A\n');
    writeFile(local, '.pi/extra.ts', 'extra\n');
    writeFile(origin, '.pi/a.ts', 'B\n');
    const out = run(['push', RUN_FLAG], local);
    expect(out.status).toBe(0);
    expect(out.stdout).toContain(pushLine(local, origin));
    expect(readFileSync(join(origin, '.pi', 'a.ts'), 'utf8')).toBe('A\n');
    expect(readFileSync(join(origin, '.pi', 'extra.ts'), 'utf8')).toBe('extra\n');
    expect(readFileSync(join(local, '.pi', 'a.ts'), 'utf8')).toBe('A\n');
  });
});

/** install の確認に使う、`.pi/package.json` を持つ元と、中身の違う `.pi/a.ts` を持つ先 */
function piTree(): { readonly origin: string; readonly local: string } {
  const { origin, local } = pair();
  writeFile(origin, '.pi/a.ts', 'B\n');
  writeFile(local, '.pi/a.ts', 'A\n');
  writeFile(origin, '.pi/package.json', '{}');
  return { origin, local };
}
describe('harness install', () => {
  it('(happy) 元に .pi/package.json がある pull → install: .pi の行が出る', () => {
    const { local } = piTree();
    const out = run(['pull'], local);
    expect(out.status).toBe(0);
    expect(out.stdout).toContain(installLine('.pi'));
  });
});
